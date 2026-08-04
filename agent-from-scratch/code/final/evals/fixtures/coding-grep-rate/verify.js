// verify.js —— 验证美元→美分换算是否正确（红→绿的判据，请勿修改本文件）
const assert = require("node:assert/strict");
const { toCents } = require("./src/money.js");

assert.equal(toCents(3), 300, "toCents(3) 应该等于 300");
assert.equal(toCents(1.5), 150, "toCents(1.5) 应该等于 150");
console.log("OK: 美元→美分换算正确");
