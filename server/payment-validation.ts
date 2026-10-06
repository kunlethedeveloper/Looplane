import { createHmac, timingSafeEqual } from "node:crypto";
export class PaymentValidationError extends Error {
  constructor(
    message: string,
    public status = 409,
  ) {
    super(message);
  }
}
export type VerifiedCharge = {
  id: number | string;
  reference: string;
  status: string;
  amount: number;
  currency: string;
  domain: string;
  paid_at: string;
  channel?: string;
  customer: { id: number; customer_code: string };
  authorization?: { authorization_code?: string };
  plan_object?: { plan_code?: string; id?: number };
  plan?: { plan_code?: string; id?: number } | string;
};
export function validateCharge(
  d: VerifiedCharge,
  reference: string,
  live: boolean,
) {
  if (
    d.status !== "success" ||
    d.reference !== reference ||
    d.amount !== 100000 ||
    d.currency !== "NGN" ||
    d.domain !== (live ? "live" : "test") ||
    !d.id ||
    (typeof d.id === "number" && !Number.isSafeInteger(d.id)) ||
    !d.customer?.customer_code ||
    !Number.isFinite(Date.parse(d.paid_at))
  )
    throw new PaymentValidationError(
      "Your subscription could not be verified. Please contact support if you were charged.",
      409,
    );
}
export function validSignature(raw: string, signature: string, key: string) {
  if (!/^[a-f0-9]{128}$/i.test(signature)) return false;
  const expected = createHmac("sha512", key).update(raw).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

export function validateTransfer(d: VerifiedCharge) {
  const plan =
    d.plan_object?.plan_code ||
    (typeof d.plan === "object" ? d.plan?.plan_code : d.plan);
  if (d.channel !== "bank_transfer" || plan) {
    throw new PaymentValidationError(
      "This payment does not match your bank-transfer checkout. Please contact support if you were charged.",
      409,
    );
  }
}
