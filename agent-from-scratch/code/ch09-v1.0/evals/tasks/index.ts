// evals/tasks/index.ts —— 评测任务总清单（第 09 章新增）
//
// 14 个任务：问答类 5 个（qa.ts）+ 修改类 5 个（modify.ts）+ 行为类 4 个
// （behavior.ts），落在 D16 约定的「10~15 个、三类任务」范围内。

import { behaviorTasks } from "./behavior.js";
import { modifyTasks } from "./modify.js";
import { qaTasks } from "./qa.js";

export const ALL_TASKS = [...qaTasks, ...modifyTasks, ...behaviorTasks];
