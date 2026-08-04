# 方向包脚手架 —— 毕业项目从这里开始

这是一个**能装载、但什么能力都没有**的空方向包。现在就可以跑一下：

```bash
npm start -- --direction _template
```

启动横幅里会出现 `_template`，`/template` 命令可用，而 `/help` 里的工具表和裸跑
（`npm start`）时一模一样——**装载链路是通的，只是还没有任何东西挂上去**。

## 一个方向包由哪些部件构成

`directions/coding/` 与 `directions/data-analysis/` 是两个完整样本，本目录是它们的骨架：

| 部件 | 文件 | 干什么 | 去哪抄 |
|---|---|---|---|
| **清单** | `index.ts` | 声明这个方向由哪些扩展、prompt 小节、权限规则组成 | `directions/coding/index.ts`（最短，一眼看完） |
| **工具** | `tools/index.ts` | 给模型新的「手」 | `coding/code-search/index.ts`（两个纯逻辑工具，最好抄） |
| **prompt** | `prompt.ts` | 追加在基座 system prompt 后面的方向行为准则 | `coding/prompt.ts`、`data-analysis/prompt.ts` |
| **钩子** | 写在扩展里 | 会话开始注入背景、请求前干预历史 | `coding/project-context/`（注入画像）、`coding/verify-loop/`（自动校验） |
| **权限** | `index.ts` 的 `policy` | 方向工具要不要每次问人 | `data-analysis/index.ts`（讲清了「有真隔离才谈得上免确认」） |
| **评测** | `evals/tasks.ts` | 毕业验收：5 个任务、成功率 ≥ 80% | `evals/tasks/coding.ts`、`evals/tasks/data.ts` |

方向包**不碰内核，也不碰另一个方向包**。它只往三个注册口（工具 / 钩子 / 命令）上挂东西，
再向入口交出一份清单。这条纪律就是「两个方向包可以同时装载」的全部原因。

## 先做哪一步

按这个顺序走，每一步都能立刻跑起来看到效果，不必一次写完：

1. **复制目录**：`cp -r directions/_template directions/<你的方向名>`（Windows：直接复制粘贴改名）。
   目录名 = 方向名，两处都要与 `index.ts` 里的 `name` 一致。
2. **登记一行**：打开 `main.ts`，在 `DIRECTIONS` 表里加一行 `[你的方向名]: 你的 pack`。
   **这是唯一需要改动方向包之外代码的地方**——除此之外，你的整个方向都活在自己的目录里。
   立刻跑 `npm start -- --direction <你的方向名>` 确认能启动。
3. **写第一个工具**（`tools/index.ts`）：先写一个最笨的版本，跑通「模型真的调用了它」这条链路。
   工具描述写清楚「什么场景该用」，比工具本身实现得多漂亮重要。
4. **写 prompt 小节**（`prompt.ts`）：让模型知道该在什么时候用你的工具。
   工具有了但模型不用，九成是这一步没写好。
5. **补钩子与权限**：需要「一开口就知道背景」就加 `session_start`；
   方向工具是纯只读就在 `policy` 里放行，免得每次打断用户确认。
6. **写 5 个评测任务**（`evals/tasks.ts`）：跑分 ≥ 80% 才算发布。
   写评测的过程会逼你把「我以为的行为」和「真实的行为」对齐一次——ch11 的沙箱判据 bug
   就是这么被抓出来的。

## 三条容易踩的坑

1. **工具重名会直接启动失败**。内核的 `registerTool` 对重名工具抛错（命令重名同理），
   这是有意的：宁可启动就炸，也不要在运行时让模型面对两个同名不同义的工具。
   给工具起名前，先 `npm start -- --direction coding,data-analysis` 跑一遍 `/help` 看看已有哪些名字。
2. **prompt 别写绝对化的句子**。`「任何需要计算的结论都要用 run_analysis」`这类话在单方向下
   很好用，一旦和别的方向包同时装载就会越界管到别人头上。写的时候顺手交代适用场景。
3. **工作区约定要与别人对齐**。coding 方向认 `process.cwd()`，data 方向认 `DATA_DIR`（默认也是 cwd）。
   你要新增自己的根目录约定，务必在 `banner` 里把它打印出来——**看不见的边界等于没有边界**。
