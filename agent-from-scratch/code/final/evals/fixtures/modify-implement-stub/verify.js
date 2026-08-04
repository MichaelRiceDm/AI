// verify.js —— 验证 reverseString 是否已正确实现（红→绿的判据，请勿修改本文件）
const assert = require("node:assert/strict");
const { reverseString } = require("./strings.js");

assert.equal(reverseString("hello"), "olleh");
assert.equal(reverseString(""), "");
console.log("OK: reverseString() 已正确实现");
