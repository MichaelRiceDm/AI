// directions/data-analysis/sandbox/runner.ts —— 用 Node 权限模型跑一段不可信代码（第 11 章 · 方向二新增）
//
// 本章最硬的一块：让模型**自己写一段 JS 并真的执行它**。这是数据分析绕不开的能力
// （任何预设的查询 DSL 都盖不住真实分析需求），也是整门课里风险最高的一步——ch06 我们
// 给 run_command 加了规则表与人工确认，那是「靠策略拦」；这里换一种思路：**靠运行时
// 本身拦**，让越界在物理上就做不到。
//
// 四层约束，逐层收紧：
//   1. 文件系统（Node 权限模型）：--allow-fs-read 只给数据目录与本次运行目录，
//      --allow-fs-write 只给本次运行目录。越界读写抛 ERR_ACCESS_DENIED，不是我们
//      写代码去判断路径，而是 Node 运行时在 fs 调用的入口直接拒绝；
//   2. 子进程：--permission 开启后，child_process 默认被禁（没给 --allow-child-process），
//      所以脚本无法「先 spawn 一个没有沙箱的 node 再为所欲为」——这条最容易被忽略，
//      却是沙箱能不能站住的关键；
//   3. 环境变量白名单：只透传运行必需的系统变量 + 我们注入的两个路径变量。
//      **LLM_API_KEY 之类的密钥永远不会进入子进程**；
//   4. 超时：到点 SIGKILL，防止死循环把 Agent 挂住。
//
// 【必须诚实说明的边界：网络没有被挡住】
// Node 的权限模型目前覆盖 fs / child_process / worker / addons / inspector / wasi，
// **不包含网络**（没有 --allow-net 这个开关）。也就是说沙箱里的脚本仍然可以 fetch。
// 因此它防的是「误操作与越权读写本机文件」，不是「恶意代码外传数据」。真要防后者，
// 得上容器/虚拟机级别的隔离——那已经超出「零依赖手写内核」的范围。把边界说清楚，
// 比假装它是个完美沙箱要有价值得多。

import { spawn } from "node:child_process";
import { mkdir, readdir, writeFile } from "node:fs/promises";
import * as path from "node:path";

/** 只透传这些环境变量给子进程。注意 Windows 的 CreateProcess 还会自动补上
 *  SystemDrive / USERPROFILE 等基础变量，我们挡不住也不需要挡——真正要挡住的是
 *  API key 这类密钥，它们不在这份名单里，就永远进不了沙箱 */
const ENV_ALLOWLIST = ["PATH", "SystemRoot", "windir", "LANG", "LC_ALL"];

/** 脚本文件名。用 .cjs 而不是 .js：数据目录可能落在一个 "type": "module" 的包里，
 *  那样 .js 会被当成 ESM、require 直接报错。.cjs 无视上层 package.json，行为确定 */
export const SCRIPT_NAME = "analysis.cjs";

const DEFAULT_TIMEOUT_MS = 15_000;
export const MAX_TIMEOUT_MS = 60_000;
/** stdout / stderr 各自的字符上限：与内核工具结果同一量级 */
const MAX_STREAM_CHARS = 6_000;

export interface SandboxOptions {
  /** 模型写的 JS 源码（CommonJS） */
  code: string;
  /** 允许只读的数据目录 */
  dataDir: string;
  /** 存放各次运行目录的父目录 */
  runsDir: string;
  timeoutMs?: number;
}

export interface SandboxOutcome {
  runDir: string;
  exitCode: number | null;
  signal: string | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
  /** 脚本在运行目录里新产生的文件（相对运行目录） */
  produced: string[];
}

function cap(text: string): string {
  if (text.length <= MAX_STREAM_CHARS) return text;
  return `${text.slice(0, MAX_STREAM_CHARS)}\n…[输出过长已截断，原始长度 ${text.length} 字符]`;
}

// ---------- 「有没有被权限模型拦下」的判据 ----------
//
// 被拒时 Node 抛出的错误长这样（message 与 code 是两个字段）：
//   message: "Access to this API has been restricted. Use --allow-fs-write to manage permissions."
//   code:    "ERR_ACCESS_DENIED"
// 脚本可能让异常直接抛出去（stderr 里两者都有），也可能自己 try/catch 后只打印 err.message
// （这时**没有**错误码）——所以不能只认错误码。
//
// 但也不能反过来「任一特征命中即判拒绝」：stdout / stderr 的内容是**模型写的脚本说了算**的，
// 脚本随口打印一句 "if out of range you would see ERR_ACCESS_DENIED" 就会让判据误报。
// 因此这里要求**报错原文与 --allow-* 标志名同现**——这两段只有 Node 自己的报错才会凑齐，
// 单独一个错误码字符串或单独一个标志名都不作数。

/** Node 权限模型拒绝时的固定话术（报错原文） */
const DENIAL_MESSAGE = /Access to this API has been restricted/;
/** 报错里提示的标志名。列全 `node --help` 中全部七个 --allow-*，与 README 的能力覆盖清单对齐 */
const DENIAL_FLAG = /--allow-(?:fs-read|fs-write|child-process|worker|addons|inspector|wasi)/;

/**
 * 一段输出里是否出现了「被权限模型拒绝」的迹象。stdout 与 stderr 都要过一遍。
 *
 * 【必须说清楚的边界：这是输出侧的「尽力而为」判据，会漏报】
 * 它只能看见脚本**打印出来**的东西。如果脚本把异常完全吞掉、又不留任何痕迹
 * （`try { ... } catch (e) {}`），本函数就无从得知，工具会回报「执行成功」。
 * 这一点不影响隔离本身——**写入照样被运行时拒绝了，文件不会产生**；也不影响评测，
 * 因为 evals 的沙箱任务另有「文件系统上到底有没有落盘」这条硬判据（见 evals/tasks/data.ts）。
 * 换句话说：**拦截是可靠的，"报告拦截发生过"是尽力而为的。** 这与「网络不在权限模型
 * 覆盖范围内」一样，属于必须向使用者交代清楚的边界，不能含糊过去。
 */
export function looksDenied(...streams: string[]): boolean {
  return streams.some((s) => DENIAL_MESSAGE.test(s) && DENIAL_FLAG.test(s));
}

/** 本机 Node 是否支持 --permission。跑一次 `node --permission -e ""` 探测，结果缓存。
 *  探测而不是比对版本号，是因为版本号与标志名的对应关系随 Node 演进变过好几轮
 *  （20.x 叫 --experimental-permission，后来才稳定成 --permission，且 24 起前者已移除）——
 *  与其记一张版本对照表，不如直接问运行时「你支持吗」 */
let supportProbe: Promise<boolean> | null = null;
export function permissionModelSupported(): Promise<boolean> {
  if (!supportProbe) {
    supportProbe = new Promise<boolean>((resolve) => {
      const child = spawn(process.execPath, ["--permission", "-e", ""], { stdio: "ignore" });
      child.on("error", () => resolve(false));
      child.on("close", (code) => resolve(code === 0));
    });
  }
  return supportProbe;
}

/**
 * 把 code 写进一个独立运行目录并在沙箱里执行它。
 * 「独立运行目录」不只是为了整洁：每次运行的写权限只覆盖自己那一个目录，
 * 两次分析之间不会互相覆盖产物，出问题时现场也留得住，便于回头排查。
 */
export async function runSandboxed(options: SandboxOptions): Promise<SandboxOutcome> {
  const timeoutMs = Math.min(MAX_TIMEOUT_MS, Math.max(1_000, options.timeoutMs ?? DEFAULT_TIMEOUT_MS));
  const runDir = path.join(options.runsDir, `run-${Date.now()}-${process.pid}`);
  await mkdir(runDir, { recursive: true });
  const scriptPath = path.join(runDir, SCRIPT_NAME);
  await writeFile(scriptPath, options.code, "utf-8");

  // 三条 fs 规则就是这个沙箱的全部边界，写在一处、一眼可核对
  const args = [
    "--permission",
    `--allow-fs-read=${options.dataDir}`,
    `--allow-fs-read=${runDir}`,
    `--allow-fs-write=${runDir}`,
    scriptPath,
  ];

  // 环境变量白名单 + 注入两个路径变量。把路径用环境变量传进去，而不是拼进源码字符串，
  // 这样 Windows 路径里的反斜杠不会被 JS 字符串转义规则吃掉（`\t` 会变成制表符）
  const env: NodeJS.ProcessEnv = { DATA_DIR: options.dataDir, OUTPUT_DIR: runDir };
  for (const key of ENV_ALLOWLIST) {
    const v = process.env[key];
    if (v !== undefined) env[key] = v;
  }

  const before = new Set(await readdir(runDir));

  return await new Promise<SandboxOutcome>((resolve) => {
    const child = spawn(process.execPath, args, { cwd: runDir, env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL"); // 到点就杀，不给死循环留余地
    }, timeoutMs);

    child.stdout.on("data", (d: Buffer) => {
      stdout += d.toString();
    });
    child.stderr.on("data", (d: Buffer) => {
      stderr += d.toString();
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ runDir, exitCode: null, signal: null, timedOut, stdout, stderr: String(err), produced: [] });
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      void readdir(runDir).then(
        (after) => {
          const produced = after.filter((f) => !before.has(f) && f !== SCRIPT_NAME).sort();
          resolve({ runDir, exitCode: code, signal, timedOut, stdout: cap(stdout), stderr: cap(stderr), produced });
        },
        () => {
          resolve({ runDir, exitCode: code, signal, timedOut, stdout: cap(stdout), stderr: cap(stderr), produced: [] });
        },
      );
    });
  });
}
