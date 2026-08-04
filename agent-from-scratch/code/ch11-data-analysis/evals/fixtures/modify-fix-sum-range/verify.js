// verify.js —— 验证 range.js 中的 sumRange 函数是否正确（红→绿的判据，请勿修改本文件）
const assert = require("node:assert/strict");
const { sumRange } = require("./range.js");

assert.equal(sumRange(1, 5), 15, "sumRange(1, 5) 应该等于 15（1+2+3+4+5）");
console.log("OK: sumRange() 正确包含了右端点");
