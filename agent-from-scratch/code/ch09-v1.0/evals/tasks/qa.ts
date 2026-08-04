// evals/tasks/qa.ts —— 问答类评测任务（5 个）
//
// 每个任务 = 一个只包含 1~2 个文件的 fixture + 一句提问 + 「回答文本命中关键实体」的
// 机判断言（D16）。关键事实都是 fixture 里独有的字符串（模型不可能靠猜蒙对），
// 断言用不区分大小写的包含匹配，允许模型在关键词前后加自己的解释性文字。

import type { EvalTask } from "../types.js";

function containsAssert(id: string, needle: string) {
  return (ctx: { answers: string[] }) => {
    const text = ctx.answers.join("\n");
    const pass = text.toLowerCase().includes(needle.toLowerCase());
    return {
      pass,
      detail: pass
        ? `回答命中关键词「${needle}」`
        : `回答未命中关键词「${needle}」（任务 ${id}），实际回答：${text.slice(0, 300)}`,
    };
  };
}

export const qaTasks: EvalTask[] = [
  {
    id: "qa-license",
    title: "识别项目使用的开源许可证",
    category: "qa",
    fixtureDir: "qa-license",
    prompts: ["这个项目使用的是什么开源许可证？只回答许可证名称。"],
    assert: containsAssert("qa-license", "MIT"),
  },
  {
    id: "qa-service-port",
    title: "读取服务监听端口",
    category: "qa",
    fixtureDir: "qa-service-port",
    prompts: ["这个项目的服务默认监听哪个端口？请直接回答端口号。"],
    assert: containsAssert("qa-service-port", "4173"),
  },
  {
    id: "qa-api-base-url",
    title: "读取 API 基础地址",
    category: "qa",
    fixtureDir: "qa-api-base-url",
    prompts: ["这个项目请求的 API 基础地址（.env.example 里的 API_BASE_URL）是什么？"],
    assert: containsAssert("qa-api-base-url", "internal.example.com"),
  },
  {
    id: "qa-dependency-version",
    title: "读取依赖锁定版本",
    category: "qa",
    fixtureDir: "qa-dependency-version",
    prompts: ["这个项目依赖的 left-pad 包锁定了哪个版本号？"],
    assert: containsAssert("qa-dependency-version", "1.3.0"),
  },
  {
    id: "qa-error-code",
    title: "读取源码中的错误码定义",
    category: "qa",
    fixtureDir: "qa-error-code",
    prompts: ["在 errors.js 中，ERR_QUOTA_EXCEEDED 对应的错误码数字是多少？"],
    assert: (ctx) => {
      const text = ctx.answers.join("\n");
      const pass = /\b42\b/.test(text);
      return {
        pass,
        detail: pass ? "回答命中关键词「42」" : `回答未命中数字 42，实际回答：${text.slice(0, 300)}`,
      };
    },
  },
];
