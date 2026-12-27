import test from "node:test";
import assert from "node:assert/strict";
import { normalizeCouponCode, parseRedeemReceipt, redeemErrorMessage } from "./redeemCode.ts";

test("coupon codes normalize the way the RPC compares them", () => {
  assert.equal(normalizeCouponCode("  spark-10 "), "SPARK-10");
  assert.equal(normalizeCouponCode(""), "");
  assert.equal(normalizeCouponCode("x".repeat(100)).length, 64);
});

test("only a real database receipt counts as redeemed", () => {
  assert.deepEqual(parseRedeemReceipt({ amount: 25, credit_balance: 75 }), { amount: 25, creditBalance: 75 });
  assert.equal(parseRedeemReceipt(null), null);
  assert.equal(parseRedeemReceipt({ amount: 0, credit_balance: 50 }), null);
  assert.equal(parseRedeemReceipt({ amount: "25", credit_balance: 75 }), null);
  assert.equal(parseRedeemReceipt({}), null);
});

test("every failure says the balance is unchanged", () => {
  for (const key of ["invalid_code", "inactive_code", "expired_code", "exhausted_code", "already_redeemed", "boom"]) {
    assert.match(redeemErrorMessage(key), /balance is unchanged/);
  }
  assert.match(redeemErrorMessage("not_signed_in"), /Sign in first/);
});
