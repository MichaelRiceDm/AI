// test/cart.test.ts —— cartTotal 的验证用例（红→绿的判据，修 bug 时请勿改本文件）

import assert from "node:assert/strict";
import { cartTotal } from "../src/cart.js";

// 用例 1：3 件 20 元 + 2 件 15 元 = 60 + 30 = 90 元，未满 100，不减
assert.equal(
  cartTotal([
    { name: "笔记本", price: 20, qty: 3 },
    { name: "钢笔", price: 15, qty: 2 },
  ]),
  90,
  "cartTotal 应按「单价 × 数量」求和",
);

// 用例 2：5 件 30 元 = 150 元，满 100 减 10 = 140 元
assert.equal(cartTotal([{ name: "台灯", price: 30, qty: 5 }]), 140, "满 100 应减 10");

console.log("OK: cartTotal 全部用例通过");
