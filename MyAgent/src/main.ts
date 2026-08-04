import { readdir, readFile } from "fs/promises";
import { ChatMessage, ContentBlock, createProvider, TextBlock, ToolDef, ToolUseBlock } from "./llm.ts";

const READ_FILE_TOOL: ToolDef = {
  name: "read_file",
  description: "读取指定路径的文本文件并返回内容，适合查看源代码、配置文件等。",
  inputSchema: {
    type: "object",
    properties: {
      path: { type: "string", description: "文件路径（相对当前目录或绝对路径）" },
    },
    required: ["path"],
  },
};

const LIST_FILES_TOOL: ToolDef = {
  name: "list_files",
  description: "列出指定目录下的文件与子目录名，适合先了解项目结构再决定读哪个文件。",
  inputSchema: {
    type: "object",
    properties: {
      path: { type: "string", description: "目录路径，默认为当前目录" },
    },
    required: [],
  },
};

function textOf(content:ContentBlock[]):string{
    return content.filter((b):b is TextBlock => b.type === "text").map((b)=>b.text).join("\n");
}

async function main():Promise<void>{
    let provider;

    try{
        provider = createProvider();
    }
    catch(err){
        console.error(err instanceof Error ? err.message : String(err));
        process.exitCode =1;
        return;
    }

    // ===== 演示二：tool use 协议，手动走一遍 =====
    console.log("═══ 演示二：tool use 协议手动走一遍 ═══\n");
    const q2 = "请列出当前路径下的所有文件。并告诉我他们的内容";
    // 模型没有记忆：这个数组就是对话的全部状态，接下来每一步都往里追加消息
    const messages: ChatMessage[] = [{ role: "user", content: q2 }];
    console.log(`发送 user 消息：${q2}\n`);

    console.log("── 第 1 步：带上工具定义发起请求 ──");
    const res2 = await provider.chat({ messages, tools:[READ_FILE_TOOL, LIST_FILES_TOOL] });

    const toolUses = res2.content.filter((b): b is ToolUseBlock => b.type === "tool_use");
  if (toolUses.length === 0) {
    // 小概率：模型没走工具、选择直接作答（或拒答）。如实打印，重跑一次通常就好
    console.log(`模型没有发起工具调用（stopReason = ${res2.stopReason}），直接回答：`);
    console.log(textOf(res2.content));
    return;
  }

const preamble = textOf(res2.content);
  if (preamble !== "") console.log(`模型附带的文字：${preamble}`);
  console.log(`模型停止生成，stopReason = ${res2.stopReason} —— 它在等我们执行工具：`);
  for (const tu of toolUses) {
    console.log(`  tool_use 块  id=${tu.id}  name=${tu.name}  input=${JSON.stringify(tu.input)}`);
  }

    messages.push({ role: "assistant", content: res2.content });
 
  console.log("\n── 第 2 步：手动执行工具（模型只提议，执行的是我们）──");
  const results: ContentBlock[] = [];
  for (const tu of toolUses) {
    let output: string;
    if (tu.name === "read_file") {
      output = await readFile(String(tu.input.path), "utf-8");
    } else if (tu.name === "list_files") {
      const dir = typeof tu.input.path === "string" && tu.input.path !== "" ? tu.input.path : ".";
      output = (await readdir(dir)).join("\n");
    } else {
      output = `错误：未知工具 "${tu.name}"`;
    }
    console.log(`  已执行 ${tu.name}（返回 ${output.length} 字符）`);
    results.push({ type: "tool_result", tool_use_id: tu.id, content: output });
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

main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
    });