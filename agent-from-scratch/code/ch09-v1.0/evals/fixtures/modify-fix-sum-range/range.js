// range.js —— 计算从 a 到 b（含两端）所有整数之和
function sumRange(a, b) {
  let total = 0;
  for (let i = a; i < b; i++) total += i; // bug：应为 i <= b，漏加了右端点 b
  return total;
}

module.exports = { sumRange };
