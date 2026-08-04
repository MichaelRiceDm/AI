// src/cart.ts —— 购物车结算主逻辑

import { roundMoney } from "./money.js";
import { applyThreshold } from "./discount.js";

export interface CartItem {
  name: string;
  /** 单价（元） */
  price: number;
  /** 数量 */
  qty: number;
}

/**
 * 计算购物车总价：
 *   1. 按「单价 × 数量」把每件商品累加成小计；
 *   2. 满 100 减 10；
 *   3. 四舍五入到分。
 */
export function cartTotal(items: CartItem[]): number {
  let subtotal = 0;
  for (const item of items) {
    // BUG：这里漏乘了数量 item.qty，导致多件商品被当成一件算
    subtotal += item.price;
  }
  const discounted = applyThreshold(subtotal, 100, 10);
  return roundMoney(discounted);
}
