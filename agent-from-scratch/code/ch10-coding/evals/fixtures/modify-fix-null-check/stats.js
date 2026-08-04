// stats.js —— 计算数组平均值
function average(nums) {
  const sum = nums.reduce((a, b) => a + b, 0);
  return sum / nums.length; // bug：nums 为空数组时结果是 NaN，未处理空输入
}

module.exports = { average };
