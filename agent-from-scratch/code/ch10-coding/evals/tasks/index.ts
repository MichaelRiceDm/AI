// evals/tasks/index.ts —— 评测任务总清单（第 09 章新增，第 10 章追加 coding 类）
//
// 16 个任务：问答类 5 个（qa.ts）+ 修改类 5 个（modify.ts）+ 行为类 4 个（behavior.ts）
// + 代码编程类 2 个（coding.ts，第 10 章 · 方向一新增，与 ch09 三类呼应）。

import { behaviorTasks } from "./behavior.js";
import { codingTasks } from "./coding.js";
import { modifyTasks } from "./modify.js";
import { qaTasks } from "./qa.js";

export const ALL_TASKS = [...qaTasks, ...modifyTasks, ...behaviorTasks, ...codingTasks];
