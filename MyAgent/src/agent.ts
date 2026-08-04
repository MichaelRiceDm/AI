//最小的agentloop

import { ChatMessage, ContentBlock, LLMProvider, TextBlock, ToolUseBlock } from "./llm.ts";
import { runTool, toolDefs } from "./tools.ts";

const MAX_TURNS = 20;

export class Agent{
    //对话历史
    private messages:ChatMessage[] = [];

    constructor(
        private provider:LLMProvider,
        private system:string
    ){}

    //处理一条用户输入

    async run(userInput:string):Promise<string>{
        this.messages.push({role:"user",content:userInput});

        for(let turn=0;turn<MAX_TURNS;turn++){
            const res = await this.provider.chat({
                system:this.system,
                messages:this.messages,
                tools:toolDefs()
                }
            )

            if(res.content.length===0){
                return "模型本轮返回了空回复，已丢弃"
            }

            this.messages.push({role:"assistant",content:res.content})

            const toolUses = res.content.filter((b): b is ToolUseBlock => b.type === "tool_use")

            if(toolUses.length===0){
                //没有工具调用说明已经足够
                const text =res.content
                    .filter((b): b is TextBlock => b.type === "text")
                    .map((b) => b.text)
                    .join("\n");
                    
                if (res.stopReason === "max_tokens") {
                    return `${text}\n（回答因达到 max_tokens 上限被截断）`;
                }
                return text;
            }

            const results: ContentBlock[] = [];
            for (const tu of toolUses) {
                printToolCall(tu);
                const output = await runTool(tu.name, tu.input);
                results.push({ type: "tool_result", tool_use_id: tu.id, content: output });
            }
 
            // 工具结果以 user 角色回填——协议如此设计：工具结果被视为「环境的输入」，
            // 与用户消息同侧。随后进入下一轮循环，让模型基于结果再决策
            this.messages.push({ role: "user", content: results });
        }
        return `已达到单次运行的最大轮数（${MAX_TURNS}），先停在这里。可以换个问法或把任务拆小后继续。`;
    }
}

function printToolCall(tu: ToolUseBlock): void {
  const args = JSON.stringify(tu.input);
  const brief = args.length > 120 ? `${args.slice(0, 120)}...` : args;
  console.log(`\x1b[90m  ⚙ ${tu.name} ${brief}\x1b[0m`);
}