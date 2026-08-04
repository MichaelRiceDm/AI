// lib/stamp.js —— 生成日志时间戳（一个也用到 pad2 的干扰项，让 grep 会命中多处）

const { pad2 } = require("./pad");

function dayStamp(month, day) {
  return `${pad2(month)}-${pad2(day)}`;
}

module.exports = { dayStamp };
