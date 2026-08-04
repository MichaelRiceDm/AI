// directions/types.ts —— 方向包契约（第 12 章新增）
//
// ch10 与 ch11 各自交付了一个方向包，但两章的「装载方式」都是硬编码在方向专用入口里的：
// 各写一个 main.ts，各自 new 一遍 Agent、各自拼一份 system prompt、各自摆一张权限规则表。
// 那时候这样写没问题——一章只有一个方向。到了统稿版，我们要让**一个入口按需装载任意组合**，
// 就必须先回答一个问题：**一个「方向包」到底由哪几样东西构成？**
//
// 答案就是下面这个接口。它是从 ch10/ch11 两个方向入口里**减出来**的，不是设计出来的：
// 把两个 main.ts 摆在一起看，逐行问「这行是入口的活，还是方向的活」，剩下属于方向的部分
// 只有四类——扩展、prompt 小节、权限规则、启动横幅。入口的活（读 argv、建 provider、
// REPL 循环、退出收尾）则被提取到唯一的 main.ts 里，三种装载共用同一份。
//
// 【为什么方向包不自己 new Agent】
// 因为一次会话只有一个 Agent、一份 system prompt、一张工具表。方向包只能**贡献材料**，
// 组装权在入口手上——否则两个方向包同时装载时，谁都想当主人，就没法组合了。
// 这条约束正是「可组合」的前提：**贡献者不拥有装配权，也不独占 Agent、system prompt
// 与工具表。**（注意措辞：这里说的不是「不许有状态」——方向扩展内部照样可以持有模块级
// 闭包状态，verify-loop 的「上一轮改过文件」标志就是；ch07 也早已交代子 Agent 与父 Agent
// 共享同一份全局工具注册表。可组合性靠的是「谁来装配」这条线，不是「有没有状态」。）

import type { Extension } from "../kernel/extensions.js";
import type { PolicyRule } from "../extensions/permissions/index.js";

export interface DirectionPack {
  /** 方向名，也是 `--direction <name>` 里用的名字，须与目录名一致 */
  name: string;
  /** 一句话说明，未知方向名报错时会连同这行一起列出来 */
  description: string;
  /** 本方向要加载的扩展，按数组顺序注册（排在基座七个扩展之后） */
  extensions: Extension[];
  /** 追加到基座 system prompt 之后的方向小节。多方向同时装载时按 --direction 的先后顺序拼接 */
  promptSections: string[];
  /** 方向专用权限规则，会前置到通用 defaultPolicy 之前（规则表第一条命中的说了算） */
  policy?: PolicyRule[];
  /** 启动横幅要额外打印的行（如数据方向的沙箱读写边界）。允许异步：数据方向要真跑一次探测 */
  banner?: () => string[] | Promise<string[]>;
}
