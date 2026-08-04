// src/discount.ts —— 优惠规则

/** 满减：金额达到 threshold 时减免 amountOff，否则原样返回 */
export function applyThreshold(amount: number, threshold: number, amountOff: number): number {
  return amount >= threshold ? amount - amountOff : amount;
}
