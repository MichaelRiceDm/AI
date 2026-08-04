// llm.ts —— 多模型适配层（第 01 章产物，第 03 章定稿前补上 usage 透传）
//
// 本课程的核心论点是 Agent = Model + Harness：Model 可替换，Harness 才是工程重点。
// 这个文件就是「可替换」的落点——对外只暴露 LLMProvider 接口，内部消息语义统一采用
// Anthropic Messages API 的格式（Agent 工具调用协议的事实标准之一），OpenAI 兼容端点
// （DeepSeek / GLM / Qwen 等）通过双向格式转换接入。零运行时依赖：直接用 Node 内置
// fetch 发 HTTP 请求，不引入任何 SDK。

// ---------- 内部标准类型（Anthropic Messages API 语义） ----------

/** 工具定义：名称 + 说明 + JSON Schema 入参。模型主要靠 description 决定何时调用；刻意不对 Schema 细节建模，保持宽松、聚焦教学主线 */
export interface ToolDef {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

/** 普通文本块 */
export interface TextBlock { type: "text"; text: string }

/** 模型发起的工具调用。id 用于稍后与执行结果配对 */
export interface ToolUseBlock {
  type: "tool_use";
  id: string;
  name: string;
  input: Record<string, unknown>;
}

/** 工具执行结果：以 user 角色回填，tool_use_id 必须与对应 tool_use 的 id 一致。
 *  协议另提供 is_error 字段用于标记失败的调用；本课程约定工具错误以普通字符串正文
 *  返回（模型同样能读懂错误文本并自我纠正），故暂不使用该字段 */
export interface ToolResultBlock {
  type: "tool_result";
  tool_use_id: string;
  content: string;
  is_error?: boolean;
}

export type ContentBlock = TextBlock | ToolUseBlock | ToolResultBlock;

/** 对话消息。没有 system 角色——Anthropic 把 system 提升为请求顶层参数 */
export interface ChatMessage {
  role: "user" | "assistant";
  content: string | ContentBlock[];
}

/** 模型停止生成的原因。"tool_use" 意味着：轮到 Harness 执行工具了 */
export type StopReason = "end_turn" | "tool_use" | "max_tokens" | "other";

/** 一次请求的 token 用量。cacheReadTokens 是命中 prompt cache 的输入 token 数（计费打折的
 *  部分），仅部分平台提供。注意两家口径不同：DeepSeek 的 prompt_tokens **已包含**命中部分，
 *  而 Anthropic 的 input_tokens **不含** cache_read_input_tokens（估算上下文总量时需相加）。
 *  这是第 05 章判断压缩时机、第 09 章 trace 与评测统计消耗的数据
 *  来源——内核冻结后无法再加字段，所以在定稿前把它透传出来。个别兼容端点不返回 usage，
 *  故整体可选 */
export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
}

export interface LLMResponse { content: ContentBlock[]; stopReason: StopReason; usage?: TokenUsage }

export interface ChatRequest {
  system?: string;
  messages: ChatMessage[];
  tools?: ToolDef[];
  maxTokens?: number;
}

/** 多模型适配的关键抽象：Agent 只依赖这个接口，不关心背后是哪家模型 */
export interface LLMProvider {
  name: string;
  model: string;
  chat(req: ChatRequest): Promise<LLMResponse>;
}

// ---------- Anthropic 官方 API ----------

export class AnthropicProvider implements LLMProvider {
  name = "anthropic";
  constructor(private apiKey: string, public model: string, private baseUrl = "https://api.anthropic.com") {}

  async chat(req: ChatRequest): Promise<LLMResponse> {
    // 内部格式即 Anthropic 格式，请求体几乎原样透传——这正是选它做内部标准的好处
    const res = await fetch(`${this.baseUrl}/v1/messages`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": this.apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: this.model,
        max_tokens: req.maxTokens ?? 4096,
        system: req.system,
        messages: req.messages,
        tools: req.tools,
        // 部分新模型默认开启「思考」，响应里会多出需要原样回传的 thinking 块，
        // 教学阶段先显式关闭，聚焦 text / tool_use 两种块。对默认的 claude-sonnet-5
        // 这样写是合法的；个别思考恒开的模型（如 claude-fable-5）不接受 disabled、
        // 会直接返回 400——届时删掉这一行即可。思考块的正式讲解见第 05 章。
        thinking: { type: "disabled" },
      }),
    });
    if (!res.ok) throw new Error(`Anthropic API 请求失败（HTTP ${res.status}）：${await res.text()}`);
    // 只声明用到的字段（text / tool_use 块的线上格式与内部类型一致），并做防御性过滤：未建模的块类型直接丢弃，不污染对话历史
    const data = (await res.json()) as {
      content: ContentBlock[];
      stop_reason: string | null;
      usage?: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number };
    };
    const content = data.content.filter((b) => b.type === "text" || b.type === "tool_use");
    return { content, stopReason: mapAnthropicStop(data.stop_reason), usage: mapAnthropicUsage(data.usage) };
  }
}

function mapAnthropicStop(reason: string | null): StopReason {
  if (reason === "end_turn" || reason === "stop_sequence") return "end_turn";
  if (reason === "tool_use" || reason === "max_tokens") return reason;
  return "other";
}

/** Anthropic 的 usage 字段 → 内部 TokenUsage（cache_read_input_tokens 即缓存命中部分） */
function mapAnthropicUsage(
  u?: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number },
): TokenUsage | undefined {
  if (!u) return undefined;
  const usage: TokenUsage = { inputTokens: u.input_tokens, outputTokens: u.output_tokens };
  if (u.cache_read_input_tokens !== undefined) usage.cacheReadTokens = u.cache_read_input_tokens;
  return usage;
}

// ---------- OpenAI 兼容端点（DeepSeek / GLM / Qwen 等） ----------
// 适配承诺仅限「OpenAI 兼容端点」（各家的 /chat/completions 兼容接口）；OpenAI 官方新模型
// 已把 max_tokens 换成 max_completion_tokens 等新参数，直连官方端点可能报错，不在本课适配承诺内。

// OpenAI Chat Completions 的消息与工具格式（仅本文件内部使用）。与 Anthropic 的三个关键差异（也是适配层存在的意义）：
//   1. 工具调用挂在 assistant 消息的 tool_calls 字段上，且 arguments 是 JSON 字符串；
//   2. 工具结果是独立的 role:"tool" 消息，而非 user 消息里的内容块；
//   3. system 是消息列表里的一条普通消息，而非顶层参数。
interface OAIToolCall { id: string; type: "function"; function: { name: string; arguments: string } }

interface OAIMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: OAIToolCall[];
  tool_call_id?: string;
}

interface OAIResponse {
  choices: Array<{ message: { content: string | null; tool_calls?: OAIToolCall[] }; finish_reason: string }>;
  // prompt_cache_hit_tokens 是 DeepSeek 对 OpenAI 格式的扩展字段（缓存命中的输入 token 数），
  // 其他平台没有该字段时映射结果里省略 cacheReadTokens 即可
  usage?: { prompt_tokens: number; completion_tokens: number; prompt_cache_hit_tokens?: number };
}

export class OpenAICompatProvider implements LLMProvider {
  name = "openai";
  constructor(private apiKey: string, public model: string, private baseUrl: string) {}

  async chat(req: ChatRequest): Promise<LLMResponse> {
    const res = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${this.apiKey}` },
      body: JSON.stringify({
        model: this.model,
        max_tokens: req.maxTokens ?? 4096,
        messages: toOAIMessages(req),
        tools: req.tools?.map((t) => ({
          type: "function",
          function: { name: t.name, description: t.description, parameters: t.input_schema },
        })),
      }),
    });
    if (!res.ok) throw new Error(`OpenAI 兼容端点请求失败（HTTP ${res.status}）：${await res.text()}`);
    const data = (await res.json()) as OAIResponse;
    const choice = data.choices[0];
    if (!choice) throw new Error("OpenAI 兼容端点返回了空的 choices，请检查 LLM_MODEL 与 LLM_BASE_URL");
    // 反向转换：OpenAI 回复 → 内部内容块
    const content: ContentBlock[] = [];
    if (choice.message.content) content.push({ type: "text", text: choice.message.content });
    for (const call of choice.message.tool_calls ?? []) {
      content.push({
        type: "tool_use", id: call.id, name: call.function.name,
        input: parseToolArguments(call.function.name, call.function.arguments),
      });
    }
    // 个别兼容端点在返回 tool_calls 时 finish_reason 仍是 "stop"，因此以实际内容为准
    const stopReason: StopReason = content.some((b) => b.type === "tool_use")
      ? "tool_use"
      : mapOAIFinish(choice.finish_reason);
    return { content, stopReason, usage: mapOAIUsage(data.usage) };
  }
}

/** OpenAI 格式的 usage 字段 → 内部 TokenUsage */
function mapOAIUsage(u?: OAIResponse["usage"]): TokenUsage | undefined {
  if (!u) return undefined;
  const usage: TokenUsage = { inputTokens: u.prompt_tokens, outputTokens: u.completion_tokens };
  if (u.prompt_cache_hit_tokens !== undefined) usage.cacheReadTokens = u.prompt_cache_hit_tokens;
  return usage;
}

/** 内部消息（Anthropic 语义）→ OpenAI 消息列表 */
function toOAIMessages(req: ChatRequest): OAIMessage[] {
  const out: OAIMessage[] = [];
  if (req.system) out.push({ role: "system", content: req.system });
  for (const msg of req.messages) {
    if (typeof msg.content === "string") {
      out.push({ role: msg.role, content: msg.content });
      continue;
    }
    if (msg.role === "assistant") {
      // 文本块合并为 content；tool_use 块转成 tool_calls，input 序列化为 JSON 字符串
      const toolCalls: OAIToolCall[] = msg.content
        .filter((b): b is ToolUseBlock => b.type === "tool_use")
        .map((b) => ({ id: b.id, type: "function", function: { name: b.name, arguments: JSON.stringify(b.input) } }));
      out.push({
        role: "assistant",
        content: joinText(msg.content) || null,
        ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
      });
    } else {
      // user 消息里的 tool_result 块 → 独立的 role:"tool" 消息。OpenAI 要求它们
      // 紧跟在带 tool_calls 的 assistant 消息之后，所以先输出工具结果、再输出普通文本
      for (const b of msg.content) {
        if (b.type === "tool_result") out.push({ role: "tool", content: b.content, tool_call_id: b.tool_use_id });
      }
      const text = joinText(msg.content);
      if (text) out.push({ role: "user", content: text });
    }
  }
  return out;
}

function joinText(blocks: ContentBlock[]): string {
  return blocks.filter((b): b is TextBlock => b.type === "text").map((b) => b.text).join("\n");
}

/** OpenAI 的 arguments 是 JSON 字符串，parse 回对象。个别模型偶尔输出坏 JSON，这里抛出带上下文的错误交给上层（main.ts 保证单轮失败不退出进程） */
function parseToolArguments(toolName: string, raw: string): Record<string, unknown> {
  if (raw.trim() === "") return {};
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    throw new Error(`模型返回的工具入参不是合法 JSON（工具 ${toolName}）：${raw}`);
  }
}

function mapOAIFinish(reason: string): StopReason {
  if (reason === "stop") return "end_turn";
  if (reason === "tool_calls") return "tool_use";
  if (reason === "length") return "max_tokens";
  return "other";
}

// ---------- 工厂：按环境变量选择 Provider ----------

// 三个配置错误分支共用下面的示例文案；首行由各分支按「实际缺什么」分别给出，避免文案自相矛盾。
const CONFIG_EXAMPLES = `miniharness 支持两种接入方式，任选其一，设置好环境变量后重新运行 npm start：

【方式一】Anthropic 官方 API
    export LLM_PROVIDER=anthropic
    export LLM_API_KEY=sk-ant-xxxxxxxx
  可选：LLM_MODEL（默认 claude-sonnet-5）、LLM_BASE_URL（默认 https://api.anthropic.com）

【方式二】OpenAI 兼容端点（DeepSeek / GLM / Qwen 等国产模型均可，以 DeepSeek 为例）
    export LLM_PROVIDER=openai
    export LLM_API_KEY=sk-xxxxxxxx
    export LLM_BASE_URL=https://api.deepseek.com/v1
    export LLM_MODEL=deepseek-chat

Windows PowerShell 请改用 $env:LLM_PROVIDER = "anthropic" 语法；完整示例与 GLM / Qwen 端点地址见本目录 README.md。`;

export function createProvider(): LLMProvider {
  const provider = process.env.LLM_PROVIDER;
  const apiKey = process.env.LLM_API_KEY;
  if (!provider || !apiKey) throw new Error(`尚未配置模型接入信息（缺少 LLM_PROVIDER / LLM_API_KEY 环境变量）。\n\n${CONFIG_EXAMPLES}`);

  if (provider === "anthropic") {
    const model = process.env.LLM_MODEL ?? "claude-sonnet-5"; // 默认模型
    return new AnthropicProvider(apiKey, model, process.env.LLM_BASE_URL ?? "https://api.anthropic.com");
  }
  if (provider === "openai") {
    const model = process.env.LLM_MODEL;
    if (!model) throw new Error(`使用 OpenAI 兼容端点时必须设置 LLM_MODEL（例如 deepseek-chat）。\n\n${CONFIG_EXAMPLES}`);
    return new OpenAICompatProvider(apiKey, model, process.env.LLM_BASE_URL ?? "https://api.openai.com/v1");
  }
  throw new Error(`不支持的 LLM_PROVIDER："${provider}"（可选值：anthropic | openai）。\n\n${CONFIG_EXAMPLES}`);
}
