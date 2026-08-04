// verify.js —— 验证 slugify 是否已从 utils.js 正确导出（红→绿的判据，请勿修改本文件）
const assert = require("node:assert/strict");
const { slugify } = require("./utils.js");

assert.equal(typeof slugify, "function", "slugify 应该被导出为一个函数");
assert.equal(slugify("Hello World"), "hello-world");
console.log("OK: slugify 已正确导出并工作正常");
