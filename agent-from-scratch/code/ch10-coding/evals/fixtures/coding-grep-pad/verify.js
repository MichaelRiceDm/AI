// verify.js —— 验证 formatClock 是否把个位数补零（红→绿的判据，请勿修改本文件）
const assert = require("node:assert/strict");
const { formatClock } = require("./lib/clock.js");

assert.equal(formatClock(9, 5), "09:05", 'formatClock(9, 5) 应该等于 "09:05"');
assert.equal(formatClock(12, 30), "12:30", 'formatClock(12, 30) 应该等于 "12:30"');
console.log("OK: formatClock 补零正确");
