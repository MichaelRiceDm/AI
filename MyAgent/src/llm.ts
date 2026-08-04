export interface ToolDef{
    name:string;
    description:string;
    inputSchema:Record<string,unknown>;//工具入参
}

//普通文本块
export interface TextBlock{
    type:'text';
    text:string;
}

//模型发起的工具调用
export interface ToolUseBlock{
    type:'tool_use';
    id:string;
    name:string;
    input:Record<string,unknown>;
}

//模型发起的工具调用结果
export interface ToolResultBlock{
    type:'tool_result';
    tool_use_id:string;
    content:string;
    is_error?:boolean;
}

export type ContentBlock = TextBlock | ToolUseBlock | ToolResultBlock;

///停止原因定义
export type StopReason = "end_turn"|"tool_use"|"max_tokens"|"others";

//对话消息
export interface ChatMessage{
    role:'user'|'assistant';
    content:string|ContentBlock[];
}

//模型回复
export interface LLMResponse{
    content:ContentBlock[];
    stopReason:StopReason
}

//发起请求
export interface ChatRequest{
    system?:string;
    messages:ChatMessage[];//消息组，约等于上下文
    tools?:ToolDef[];//一系列工具定义
    maxTokens?:number;//最大tokens数
}

export interface LLMProvider{
    name:string;
    model:string;
    chat(request:ChatRequest):Promise<LLMResponse>;///获得request返回response
}

export class AnthropicProvider implements LLMProvider{
    name = "anthropic";
    constructor(private apiKey:string,public model:string,private baseUrl = "https://api.anthropic.com"){}

    async chat(req: ChatRequest): Promise<LLMResponse> {
        const res = await fetch(`${this.baseUrl}/v1/complete`,{
            method: 'POST',
            headers: {"content-type":"application/json","x-api-key":this.apiKey,"anthropic-version":"2023-10-16"},
            body: JSON.stringify({
                model:this.model,
                max_tokens: req.maxTokens ??4096,
                system:req.system,
                messages:req.messages,
                tools:req.tools,
                thinking: {type:"disabled"},
            })
        });
        if(!res.ok)throw new Error(`Anthropic API 请求失败（HTTP ${res.status}）：${await res.text()}`);
        const data =(await res.json()) as {content:ContentBlock[],stop_reason:string|null};
        const content = data.content.filter((b)=>b.type === 'text' || b.type === 'tool_use');
        return {
            content,
            stopReason: mapAnthropicStop(data.stop_reason)
        }
    }
}
function mapAnthropicStop(reason: string | null): StopReason {
  if (reason === "end_turn" || reason === "stop_sequence") return "end_turn";
  if (reason === "tool_use" || reason === "max_tokens") return reason;
  return "others";
}
///OpenAI提供端点
interface OAIToolCall{
    id:string;
    type:"function";
    function: {
        name:string;     
        arguments: string   
    }
}
interface OAIMessage{
    role:"system"|"user"|"assistant"|"tool";
    content:string|null;
    tool_calls?:OAIToolCall[];
    tool_call_id?:string;
}
interface OAIResponse{
    choices:Array<{
        message:{content:string|null;tool_calls?:OAIToolCall[]};
        finish_reason:string;
    }>;
}

///OpenAI提供端点
export class OpenAIProvider implements LLMProvider{
    name = "openai";
    constructor(private apiKey:string,public model:string,private baseUrl:string){}
    async chat(req: ChatRequest): Promise<LLMResponse> {
        const res =await fetch(`${this.baseUrl}/chat/completions`,{
            method: "POST",
            headers: {"content-type":"application/json",authorization:`Bearer ${this.apiKey}`},//鉴权头
            body: JSON.stringify({
                model:this.model,
                max_tokens: req.maxTokens ?? 4096,
                messages:toOAMessages(req),
                tools:req.tools?.map((t)=>({
                    type:"function",
                    function:{
                        name:t.name,
                        description:t.description,
                        parameters: t.inputSchema
                    }
                }))
            })
        });

        if (!res.ok) throw new Error(`OpenAI 兼容端点请求失败（HTTP ${res.status}）：${await res.text()}`);

        const data = (await res.json()) as OAIResponse;
        const choice = data.choices[0];
        if(!choice) throw new Error("OpenAI 兼容端点返回无效响应：缺少 choices");

        //OpenAI -> 内部内容快
        const content:ContentBlock[] = [];
        if(choice.message.content)content.push({type:"text",text:choice.message.content});
        for(const call of choice.message.tool_calls ?? []){
            content.push({
                type:"tool_use",
                id:call.id,
                name:call.function.name,
                input:parseToolArguments(call.function.name, call.function.arguments)
            });
        }

        const stopReason:StopReason = content.some((b)=>b.type === "tool_use")
        ?"tool_use"
        :mapOAIFinish(choice.finish_reason);
        return {content,stopReason};
    }
}

function toOAMessages(req:ChatRequest):OAIMessage[]{
    const out:OAIMessage[] = [];
    if(req.system)out.push({role:"system",content:req.system});
    for(const msg of req.messages){
        if(typeof msg.content === "string"){
            out.push({role:msg.role,content:msg.content});
            continue;
        }
        if(msg.role === "assistant"){
            const toolCalls:OAIToolCall[] = msg.content
                .filter((b):b is ToolUseBlock => b.type === "tool_use")
                .map((b)=>({
                    id:b.id,
                    type:"function",
                    function:{
                        name:b.name,
                        arguments:JSON.stringify(b.input)
                    }
                }));
            out.push({
                role:"assistant",
                content:joinText(msg.content)||null,
                ...(toolCalls.length>0?{tool_calls:toolCalls}:{})
            });
        }
        else{
            for(const b of msg.content){
                if(b.type === "tool_result"){
                    out.push({role:"tool",content:b.content,tool_call_id:b.tool_use_id});
                }
            }
            const text = joinText(msg.content);
            if(text)out.push({role:msg.role,content:text});
        }
    }
    return out;
}

function joinText(blocks:ContentBlock[]):string{
    return blocks.filter((b):b is TextBlock => b.type === "text").map((b)=>b.text).join("\n");
}

function parseToolArguments(toolName:string,raw:string){
    if(raw.trim()===""){
        return {};
    }
    try{
        return JSON.parse(raw) as Record<string,unknown>;
    } catch {
        throw new Error(`工具参数解析失败：${raw}`);
    }
}

function mapOAIFinish(reason:string):StopReason{
    if(reason === "stop")return "end_turn";
    if(reason === "tool_calls")return "tool_use";
    if(reason === "length")return "max_tokens";
    return "others";
}

export function createProvider():LLMProvider{
    const provider = process.env.LLM_PROVIDER;
    const apiKey = process.env.LLM_API_KEY;
    console.log(`LLM_PROVIDER=${provider}, LLM_API_KEY=${apiKey?"已配置":"未配置"}`);
    if(!provider||!apiKey)throw new Error("未配置 LLM_PROVIDER 或 LLM_API_KEY");
    if(provider === "anthropic"){
        const model = process.env.LLM_MODEL ?? "claude-sonnet-5";
        return new AnthropicProvider(apiKey,model,process.env.LLM_BASE_URL);
    }
    if(provider === "openai"){
        const model = process.env.LLM_MODEL;
        if(!model)throw new Error("未配置 LLM_MODEL");
        return new OpenAIProvider(apiKey,model,process.env.LLM_BASE_URL??"https://api.openai.com/v1");
    }
    throw new Error(`不支持的 LLM_PROVIDER: ${provider}`);
}