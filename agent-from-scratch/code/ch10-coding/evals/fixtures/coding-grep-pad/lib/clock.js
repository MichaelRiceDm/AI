// lib/clock.js —— 把时分格式化成 HH:MM

const { pad2 } = require("./pad");

function formatClock(hour, minute) {
  return `${pad2(hour)}:${pad2(minute)}`;
}

module.exports = { formatClock };
