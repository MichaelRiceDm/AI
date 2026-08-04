// src/money.js —— 金额换算

const { CENTS_PER_DOLLAR } = require("./rates");

/** 把「美元」金额换算成「美分」整数 */
function toCents(dollars) {
  return dollars * CENTS_PER_DOLLAR;
}

module.exports = { toCents };
