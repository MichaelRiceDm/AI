// extensions/permissions/policy.ts —— 允许 / 拒绝 / 确认的裁决规则（第 06 章新增）
//
// 权限层要回答的问题只有一个：这次工具调用，是「直接放行」「直接拒绝」还是「问一下人」？
// 这里把判断收敛成一份规则表，而不是散落各处的 if/else——规则按顺序匹配，第一条命中
// 的说了算。denylist 规则天然排在前面：哪怕某个工具本身在允许名单里，命中一条更具体
// 的拒绝规则也应该优先拦下——这是权限系统里「更具体的规则优先」的常见做法。
//
// 这套规则与 kernel/agent.ts 构造器的 allowedTools 是两回事，不要混为一谈：
// allowedTools 是「这个 Agent 实例压根看不见哪些工具」（第 07 章只读子 Agent 的落点，
// 在工具定义下发前就过滤掉了）；这里是「看得见、但每次调用都要过一遍安检」——
// 两层机制职责不同，本章的规则表完全建在 before_tool 之上，不触碰、不复用前者。

import type { ToolCall } from "../../kernel/extensions.js";

export type Verdict = "allow" | "deny" | "confirm";

export interface PolicyRule {
  /** 规则命中时的裁决 */
  verdict: Verdict;
  /** 命中条件之一：工具名必须在此列表内（不传 = 对所有工具生效） */
  tools?: string[];
  /** 命中条件之二：对本次调用做任意判断（路径前缀、命令关键词……），与 tools 是 AND 关系 */
  match?: (call: ToolCall) => boolean;
  /** 命中时的说明：deny 时作为理由回给模型，confirm 时作为提示文案给人看 */
  reason: string;
}

/** 取入参里的一个字符串字段，取不到就当空字符串——规则匹配不该因为类型不对而报错崩溃 */
function str(call: ToolCall, key: string): string {
  const v = call.input[key];
  return typeof v === "string" ? v : "";
}

/** run_command 命中即直接拒绝（不问人）的命令特征：只挑「基本没有正当用途、
 *  后果又不可逆或涉及泄密」的这一类。黑名单刻意收窄——过度宽泛会连累正常操作，
 *  逼着人养成看到确认弹窗就无脑按 y 的习惯，反而让确认机制形同虚设 */
const DANGEROUS_COMMAND_PATTERNS: RegExp[] = [
  /rm\s+-rf\s+[\/~]/i, // 递归强删根目录 / 家目录
  /\brd\b[^\n]*\/s\b/i, // Windows cmd：rd /s 递归删除
  /remove-item[^\n]*-recurse/i, // PowerShell：Remove-Item -Recurse
  /:\(\)\{\s*:\|:.*\};:/, // 经典 fork 炸弹
  /mkfs\./i, // 格式化文件系统
  /\bformat\s+[a-z]:/i, // Windows：格式化盘符
  />\s*\/dev\/sd/i, // 直接写块设备
  /curl[^|]*\|\s*(sh|bash)/i, // 下载后管道执行——远程代码执行的经典写法
  /wget[^|]*\|\s*(sh|bash)/i,
  /\.ssh[\\/]id_rsa|\.aws[\\/]credentials/i, // 读取/外泄常见密钥文件
];

/** write_file / edit_file 命中即拒绝的路径特征：明显越出「当前项目目录」的敏感路径 */
const DANGEROUS_PATH_PATTERNS: RegExp[] = [
  /^[a-zA-Z]:\\+(windows|program files)/i, // Windows 系统目录
  /^\/(etc|bin|usr|system)\b/i, // *nix 系统目录
  /\.\.[\\/]/, // 路径穿越
];

/** 默认策略：教学用的合理起点。真实项目应按自己的风险偏好增删规则——
 *  这份表就是本章「allowlist / denylist」的具体样子，比抽象讲解直观得多 */
export const defaultPolicy: PolicyRule[] = [
  {
    verdict: "deny",
    tools: ["run_command"],
    match: (call) => DANGEROUS_COMMAND_PATTERNS.some((re) => re.test(str(call, "command"))),
    reason: "命中危险命令特征（如递归删除、管道执行远程脚本、读取密钥文件），直接拦截，不进入人工确认",
  },
  {
    verdict: "deny",
    tools: ["write_file", "edit_file"],
    match: (call) => DANGEROUS_PATH_PATTERNS.some((re) => re.test(str(call, "path"))),
    reason: "目标路径疑似指向系统目录或存在路径穿越，直接拦截",
  },
  {
    verdict: "allow",
    tools: ["read_file", "list_files"],
    reason: "只读工具，不改变任何状态，直接放行",
  },
  {
    verdict: "confirm",
    tools: ["write_file", "edit_file", "run_command"],
    reason: "会改动本机文件或执行命令，需人工确认",
  },
];

/** 按顺序找第一条命中的规则；工具名不在 tools 内视为不命中；规则没写 match 函数
 *  视为「只按工具名判断」。全部规则都不命中时（比如未来新增的工具、当前策略没
 *  覆盖到），默认转人工确认——「不认识的工具，宁可问一下」比默认放行更安全 */
export function evaluatePolicy(call: ToolCall, rules: PolicyRule[]): { verdict: Verdict; reason: string } {
  for (const rule of rules) {
    if (rule.tools && !rule.tools.includes(call.name)) continue;
    if (rule.match && !rule.match(call)) continue;
    return { verdict: rule.verdict, reason: rule.reason };
  }
  return { verdict: "confirm", reason: `工具 "${call.name}" 不在已知规则内，默认转人工确认` };
}
