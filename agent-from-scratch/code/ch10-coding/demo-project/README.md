# demo-shop —— 待修 bug 的迷你购物车结算库

这是第 10 章 coding 方向的端到端 demo 目标：一个**故意留了一个 bug** 的迷你 TypeScript 项目，
供 coding 方向 Agent 走完整链路——用 `grep` 在多个源文件里定位问题、用 `edit_file` 修复、
再用验证循环跑 `test` 转绿。

## 结构

```
src/money.ts       金额四舍五入到分
src/discount.ts    满减规则
src/cart.ts        购物车结算主逻辑（bug 藏在这里）
test/cart.test.ts  验证用例（红→绿的判据，修 bug 时请勿改）
```

## 当前状态

`npm run typecheck` 通过（没有类型错误），但 `npm run test` **失败**：`cartTotal` 把
「单价 × 数量」算错了，多件商品被当成一件计价。任务就是找到并修复它，让 `test` 转绿。

> 直接在本目录 `npm run test` 需要能解析到父快照的 `tsx`；推荐用快照根目录的
> `npm run demo` 启动 coding 方向 Agent（它会把本目录设为工作目录并自动补好 PATH），
> 具体见上一级目录 README「端到端 demo」一节。
