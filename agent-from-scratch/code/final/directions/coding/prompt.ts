// directions/coding/prompt.ts —— 方向一（代码编程专精）的 system prompt 小节（第 10 章新增）
//
// 这里刻意**不重写**基座的 system prompt（prompts.ts，一字未改），只提供几节编程方向特有的
// 行为准则，由入口追加在基座 prompt 之后。这正是「在通用基座上做产品化」的姿态：不推翻通用
// 行为，只在其上叠加方向特化。两节各对应本方向的一件事：
//   · 「代码检索」——引导模型优先用 grep/glob 定位，而不是靠猜或漫无目的地 read_file；
//   · 「改完就自查」——引导模型改完代码后调用 run_checks 自验（这正是验证循环「路 A」
//     赖以生效的那句话：路 A 的强制力全靠 system prompt 这一段，改掉它路 A 就形同虚设，
//     对比路 B 的 hook 强制——正文会拿这段 prompt 与那个 hook 做对照）。
//
// 【第 12 章改动】ch10 这里导出的是一个 buildCodingSystemPrompt() 函数（基座 prompt + 两节）。
// 统稿版改为**只导出小节数组**：两个方向包同时装载时，基座 prompt 只能拼一次，谁也不能
// 各自拼一份完整 prompt——「贡献材料、不拥有装配权」这条约束在 prompt 上同样成立。
// 两节的文本本身逐字未改。

const CODE_SEARCH_GUIDE = [
  "## 代码检索",
  "定位代码时优先使用 grep（按正则搜内容）和 glob（按文件名模式找文件），它们跨平台、结果稳定、有条数上限；",
  "不要用 run_command 手搓 grep/find/findstr——那既不跨平台，输出也可能大到打爆上下文。",
  "先用 grep/glob 缩小到具体文件与行号，再用 read_file 看细节，是最省往返的做法。",
].join("\n");

const VERIFY_GUIDE = [
  "## 改完就自查",
  "你是一个编程助手，修改代码不是终点、让校验转绿才是。",
  "每当你用 edit_file / write_file 改动了文件后，应当调用 run_checks 跑一遍项目校验（typecheck / test / lint）；",
  "看到红灯（有校验未通过）就继续修，直到全部转绿，再向用户报告任务完成——不要在还有红灯时就声称改好了。",
].join("\n");

/** 方向一贡献的 system prompt 小节，由入口追加在基座 prompt 之后 */
export const CODING_PROMPT_SECTIONS = [CODE_SEARCH_GUIDE, VERIFY_GUIDE];
