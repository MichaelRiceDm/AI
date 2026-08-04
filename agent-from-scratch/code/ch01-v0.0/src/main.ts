// main.ts —— 单次请求演示脚本（第 01 章）：与模型对话，并手动扮演一次 Harness
//
// 本章还没有 Agent，更没有循环（那是第 02 章的主角）。这个脚本从上到下跑一遍就退出，
// 依次演示两件事：
//   演示一：纯文本一问一答——Messages API 的最小用法；
//   演示二：tool use 协议手动走一遍——模型「提议」调用工具，我们手动执行、手动回填。
// 请把演示二的每一步看仔细：模型从不执行任何东西，它只输出结构化的「调用提议」；
// 真正读文件、把结果传回去的，全是本脚本——也就是 Harness，此刻由你人肉扮演。
// 第 02 章会把这段手动流程封装成 agent loop，Agent 从此自己转起来。

import { readFile } from "node:fs/promises";
import { createProvider } from "./llm.js";
import type { ChatMessage, ContentBlock, TextBlock, ToolDef, ToolUseBlock } from "./llm.js";

// ---------- 演示用的工具「定义」 ----------
// 注意这里只有说明书（名称 + 用途 + 参数 Schema），没有实现——发给模型的仅仅是这份说明书。
// 模型主要靠 description 决定何时调用；真正的执行代码在下面 main() 里，模型根本看不到。
const READ_FILE_TOOL: ToolDef = {
  name: "read_file",
  description: "读取指定路径的文本文件并返回内容，适合查看源代码、配置文件等。",
  input_schema: {
    type: "object",
    properties: {
      path: { type: "string", description: "文件路径（相对当前目录或绝对路径）" },
    },
    required: ["path"],
  },
};

/** 把回复内容里的文本块拼成可打印的字符串（tool_use 块另行单独展示） */
function textOf(content: ContentBlock[]): string {
  return content.filter((b): b is TextBlock => b.type === "text").map((b) => b.text).join("\n");
}

async function main(): Promise<void> {
  // 未配置 API key 时 createProvider 会抛出中文配置引导：打印后退出，不甩堆栈吓人
  let provider;
  try {
    provider = createProvider();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
    return;
  }

  console.log(`miniharness v0.0 —— 与模型对话（模型：${provider.name} / ${provider.model}）\n`);

  // ===== 演示一：纯文本一问一答 =====
  // 一次最普通的请求：messages 数组里只有一条 user 消息，不带任何工具
  console.log("═══ 演示一：纯文本一问一答 ═══\n");
  const q1 = "用一两句话回答：AI Agent 和普通聊天机器人的区别是什么？";
  console.log(`发送 user 消息：${q1}\n`);
  const res1 = await provider.chat({ messages: [{ role: "user", content: q1 }] });
  // stopReason 是模型停笔的原因："end_turn" 表示它认为自己说完了
  console.log(`模型回复（stopReason = ${res1.stopReason}）：`);
  console.log(`${textOf(res1.content)}\n`);

  // ===== 演示二：tool use 协议，手动走一遍 =====
  console.log("═══ 演示二：tool use 协议手动走一遍 ═══\n");
  const q2 = "请读取 package.json，告诉我这个项目的名字和启动命令。";
  // 模型没有记忆：这个数组就是对话的全部状态，接下来每一步都往里追加消息
  const messages: ChatMessage[] = [{ role: "user", content: q2 }];
  console.log(`发送 user 消息：${q2}\n`);

  console.log("── 第 1 步：带上工具定义发起请求 ──");
  const res2 = await provider.chat({ messages, tools: [READ_FILE_TOOL] });

  const toolUses = res2.content.filter((b): b is ToolUseBlock => b.type === "tool_use");
  if (toolUses.length === 0) {
    // 小概率：模型没走工具、选择直接作答（或拒答）。如实打印，重跑一次通常就好
    console.log(`模型没有发起工具调用（stopReason = ${res2.stopReason}），直接回答：`);
    console.log(textOf(res2.content));
    return;
  }

  // 模型在文字之外「停在了 tool_use」——它交出一份调用提议，然后等着
  const preamble = textOf(res2.content);
  if (preamble !== "") console.log(`模型附带的文字：${preamble}`);
  console.log(`模型停止生成，stopReason = ${res2.stopReason} —— 它在等我们执行工具：`);
  for (const tu of toolUses) {
    console.log(`  tool_use 块  id=${tu.id}  name=${tu.name}  input=${JSON.stringify(tu.input)}`);
  }

  // 模型的回复必须原样进入历史——尤其是 tool_use 块：
  // 下一次请求时 API 会校验每个 tool_use 的 id 都有配对的 tool_result
  messages.push({ role: "assistant", content: res2.content });

  console.log("\n── 第 2 步：手动执行工具（模型只提议，执行的是我们）──");
  const results: ContentBlock[] = [];
  for (const tu of toolUses) {
    // 真正的「执行」发生在这里——在你这台机器上，而不是模型那边
    const filePath = String(tu.input.path);
    const fileText = await readFile(filePath, "utf-8");
    console.log(`  已读取 ${filePath}（${fileText.length} 字符）`);
    // 执行结果做成 tool_result 块，tool_use_id 与提议的 id 一一配对
    results.push({ type: "tool_result", tool_use_id: tu.id, content: fileText });
  }

  console.log("\n── 第 3 步：把 tool_result 以 user 角色回填，再次请求 ──");
  // 协议如此设计：工具结果被视为「环境的输入」，与用户消息同侧，所以角色是 user
  messages.push({ role: "user", content: results });
  const res3 = await provider.chat({ messages, tools: [READ_FILE_TOOL] });

  if (res3.stopReason === "tool_use") {
    // 模型又提出了新的调用提议。手动流程到此打住——抄一轮已经够繁琐了；
    // 「自动重复 提议→执行→回填 直到模型说完」正是第 02 章 agent loop 的全部使命
    console.log("模型又提出了新的工具调用。手动流程到此为止——把它自动化，就是第 02 章的 agent loop。");
    return;
  }
  console.log(`最终回答（stopReason = ${res3.stopReason}）：`);
  console.log(textOf(res3.content));
  console.log("\n刚才第 1~3 步的抄写与回填，你就是 Harness 本身。第 02 章把这套流程写成循环，交给代码去转。");
}

// 运行途中的意外（网络抖动、API 限流、文件读不到…）统一在这里兜底：
// 打印带上下文的错误信息即可，单次演示脚本没有「继续对话」可言，退出是合理结局
void main().catch((err) => {
  console.error(`\n[出错了] ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
