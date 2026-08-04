// lib/pad.js —— 数字补零工具

// bug：应该把个位数补零成两位（如 5 -> "05"），这里却直接原样转成字符串
function pad2(n) {
  return String(n);
}

module.exports = { pad2 };
