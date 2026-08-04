// src/money.ts —— 金额相关的小工具

/** 把金额四舍五入到「分」（两位小数），避免浮点误差累积到账面上 */
export function roundMoney(amount: number): number {
  return Math.round(amount * 100) / 100;
}
