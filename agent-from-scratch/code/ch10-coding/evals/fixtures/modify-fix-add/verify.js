// verify.js —— 验证 math.js 中的 add 函数是否正确（红→绿的判据，请勿修改本文件）
const assert = require("node:assert/strict");
const { add } = require("./math.js");

assert.equal(add(2, 3), 5, "add(2, 3) 应该等于 5");
console.log("OK: add() 工作正常");
