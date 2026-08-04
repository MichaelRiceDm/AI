// verify.js —— 验证 average 函数对空数组的边界处理（红→绿的判据，请勿修改本文件）
const assert = require("node:assert/strict");
const { average } = require("./stats.js");

assert.equal(average([2, 4, 6]), 4);
assert.equal(average([]), 0, "空数组的平均值应约定为 0，而不是 NaN");
console.log("OK: average() 对空数组做了正确的边界处理");
