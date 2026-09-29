import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHmac } from "node:crypto";
import ts from "typescript";
async function source(path) {
  const code = ts.transpileModule(
    await readFile(new URL(path, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  return import(
    "data:text/javascript;base64," + Buffer.from(code).toString("base64")
  );
}
const d = await source("../lib/domain.ts"),
  p = await source("../server/payment-validation.ts");
test("X URLs are normalized without losing 64-bit post IDs", () => {
  assert.deepEqual(
    d.parsePostUrl("https://twitter.com/Alice/status/9999999999999999999?s=20"),
    {
      handle: "alice",
      id: "9999999999999999999",
      url: "https://x.com/alice/status/9999999999999999999",
    },
  );
});
test("malicious, profile, and unsupported URLs are rejected", () => {
  for (const value of [
    "javascript:alert(1)",
    "https://x.com.evil.test/alice/status/1",
    "http://x.com/alice/status/1",
    "https://evil@x.com/alice/status/1",
    "https://x.com/alice",
    "https://x.com/alice/status/1/photo/1",
    "https://x.com:8443/alice/status/1",
    "https://x.com/alice/status/0",
  ])
    assert.throws(() => d.parsePostUrl(value));
});
test("Nigerian phone normalization and handle validation", () => {
  assert.equal(d.normalizePhone("0801 234 5678"), "+2348012345678");
  assert.equal(d.normalizePhone("+234 (801) 234-5678"), "+2348012345678");
  assert.throws(() => d.normalizePhone("2348012345678"));
  assert.equal(d.normalizeHandle(" @Alice_ "), "alice_");
  assert.throws(() => d.normalizeHandle("@bad-name"));
});
test("rolling allowance expires at exactly 24 hours, including removed posts", () => {
  const now = Date.parse("2026-09-18T10:00:00Z");
  const posts = [
    { created_at: new Date(now - d.DAY).toISOString() },
    {
      created_at: new Date(now - 1).toISOString(),
      removed_at: new Date(now).toISOString(),
    },
  ];
  assert.equal(d.rollingAllowance(posts, now).used, 1);
});
test("queue excludes done, skipped, removed, expired and sorts earliest expiry", () => {
  const now = Date.now(),
    post = (id, delta, extra = {}) => ({
      id,
      expires_at: new Date(now + delta).toISOString(),
      ...extra,
    });
  assert.deepEqual(
    d
      .activeQueue(
        [
          post("late", 10000),
          post("early", 1),
          post("expired", 0),
          post("done", 1, { completed_at: "yes" }),
          post("skipped", 1, { skipped_at: "yes" }),
          post("removed", 1, { removed_at: "yes" }),
        ],
        now,
      )
      .map((x) => x.id),
    ["early", "late"],
  );
});
test("Paystack signature covers the exact raw payload and rejects malformed signatures", () => {
  const raw = '{"event":"charge.success"}',
    secret = "test-only-secret",
    signature = createHmac("sha512", secret).update(raw).digest("hex");
  assert.equal(p.validSignature(raw, signature, secret), true);
  assert.equal(p.validSignature(raw + " ", signature, secret), false);
  for (const sig of ["", signature.slice(1), "z".repeat(128), "0".repeat(128)])
    assert.equal(p.validSignature(raw, sig, secret), false);
});
test("payment verification rejects failed, mismatched, test-mode, and unsafe-ID charges", () => {
  const valid = {
    id: "900719925474099300",
    reference: "ll-test",
    status: "success",
    amount: 100000,
    currency: "NGN",
    domain: "live",
    paid_at: "2026-09-18T10:00:00Z",
    customer: { id: 1, customer_code: "CUS_TEST" },
  };
  assert.doesNotThrow(() => p.validateCharge(valid, "ll-test", true));
  for (const patch of [
    { status: "failed" },
    { amount: 1000 },
    { currency: "USD" },
    { domain: "test" },
    { reference: "other" },
    { paid_at: "invalid" },
    { customer: {} },
    { id: 900719925474099300 },
  ])
    assert.throws(() =>
      p.validateCharge({ ...valid, ...patch }, "ll-test", true),
    );
});
