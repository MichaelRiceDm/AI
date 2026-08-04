// src/report.js —— 生成金额报表（也依赖 toCents 的干扰项，让检索会命中多处）

const { toCents } = require("./money");

function formatLine(label, dollars) {
  return `${label}: ${toCents(dollars)} 美分`;
}

module.exports = { formatLine };
