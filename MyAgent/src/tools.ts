import { ToolDef } from "./llm.ts";

//工具系统集合
export interface Tool {
  def: ToolDef;
  run(input: Record<string, unknown>): Promise<string>;
}

const tools: Tool[] = [readFileTool, listFilesTool, runCommandTool];

export function toolDefs(): ToolDef[] {
  return tools.map((t) => t.def);
}

//按名称执行工具
export async function runTool(name:string,input:Record<string,unknown>):Promise<string>{
    const tool = tools.find((t) => t.def.name === name);

    if(!tool){
        return `错误：未知工具 "${name}"（可用工具：${tools.map((t) => t.def.name).join("、")}）`;
    }

    try{
        return await tool.run(input);
    }catch(err){
        return `工具 ${name} 执行出错：${err instanceof Error ? err.message : String(err)}`;
    }
}

/** 单个工具结果的输出上限（字符）。粗略估算 1 token ≈ 1~4 字符 */
const MAX_RESULT_CHARS = 8_000;
/** read_file 拒读阈值（字节）：超过就引导模型换策略，而不是硬塞进上下文 */
const MAX_FILE_BYTES = 256 * 1024;
/** list_files 返回条目上限 */
const MAX_ENTRIES = 500;
/** run_command 超时（毫秒）：防止模型跑出一个永不结束的命令卡死整个循环 */
const COMMAND_TIMEOUT_MS = 30_000;
/** 递归遍历时跳过的目录：体积巨大且几乎不含模型需要的信息 */
const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "coverage", "__pycache__"]);