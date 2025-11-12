import { describe, it, expect, beforeEach } from "vitest";
import { stringUtf8CV, uintCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_PERMIT_NOT_FOUND = 101;
const ERR_INSUFFICIENT_PAYMENT = 102;
const ERR_INVALID_CURRENCY = 103;
const ERR_INVALID_AMOUNT = 104;
const ERR_FEE_NOT_SET = 105;
const ERR_ALREADY_PAID = 106;
const ERR_REFUND_FAILED = 107;
const ERR_INVALID_STATE = 108;
const ERR_AUTHORITY_NOT_SET = 109;
const ERR_PAYMENT_LOCKED = 114;

interface FeeEntry {
  amount: number;
  currency: string;
  paid: boolean;
  payer: string;
  expiresIn: number;
  locked: boolean;
  paymentMethod: string;
}

interface RefundEntry {
  amount: number;
  reason: string;
  refundedBy: string;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class PaymentProcessorMock {
  state: {
    authorityPrincipal: string | null;
    paymentGracePeriod: number;
    paymentDeadlineBlocks: number;
    permitFees: Map<number, FeeEntry>;
    permitRefunds: Map<number, RefundEntry>;
  } = {
    authorityPrincipal: null,
    paymentGracePeriod: 100,
    paymentDeadlineBlocks: 1000,
    permitFees: new Map(),
    permitRefunds: new Map(),
  };
  caller: string = "STAPPLICANT";
  stxTransfers: Array<{ amount: number; from: string; to: string }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      authorityPrincipal: null,
      paymentGracePeriod: 100,
      paymentDeadlineBlocks: 1000,
      permitFees: new Map(),
      permitRefunds: new Map(),
    };
    this.caller = "STAPPLICANT";
    this.stxTransfers = [];
  }

  setAuthority(newAuth: string): Result<boolean> {
    if (this.state.authorityPrincipal !== null) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    this.state.authorityPrincipal = newAuth;
    return { ok: true, value: true };
  }

  setPaymentConfig(
    gracePeriod: number,
    deadlineBlocks: number
  ): Result<boolean> {
    if (this.caller !== this.state.authorityPrincipal) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    if (
      gracePeriod <= 0 ||
      gracePeriod > 1000 ||
      deadlineBlocks <= 10 ||
      deadlineBlocks > 5000
    ) {
      return { ok: false, value: ERR_INVALID_AMOUNT };
    }
    this.state.paymentGracePeriod = gracePeriod;
    this.state.paymentDeadlineBlocks = deadlineBlocks;
    return { ok: true, value: true };
  }

  recordFee(
    permitId: number,
    amount: number,
    currency: string,
    paymentMethod: string,
    expiresIn: number
  ): Result<boolean> {
    if (this.caller !== this.state.authorityPrincipal) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    if (
      amount <= 0 ||
      !["STX", "USD"].includes(currency) ||
      !["STX", "TOKEN"].includes(paymentMethod)
    ) {
      return { ok: false, value: ERR_INVALID_CURRENCY };
    }
    if (expiresIn <= 10 || expiresIn > 10000) {
      return { ok: false, value: ERR_INVALID_AMOUNT };
    }
    if (this.state.permitFees.has(permitId)) {
      return { ok: false, value: ERR_ALREADY_PAID };
    }
    this.state.permitFees.set(permitId, {
      amount,
      currency,
      paid: false,
      payer: this.caller,
      expiresIn,
      locked: false,
      paymentMethod,
    });
    return { ok: true, value: true };
  }

  lockPayment(permitId: number): Result<boolean> {
    if (this.caller !== this.state.authorityPrincipal) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    const fee = this.state.permitFees.get(permitId);
    if (!fee || !fee.paid) {
      return { ok: false, value: ERR_INVALID_STATE };
    }
    this.state.permitFees.set(permitId, { ...fee, locked: true });
    return { ok: true, value: true };
  }

  unlockPayment(permitId: number): Result<boolean> {
    if (this.caller !== this.state.authorityPrincipal) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    const fee = this.state.permitFees.get(permitId);
    if (!fee || !fee.locked) {
      return { ok: false, value: ERR_INVALID_STATE };
    }
    this.state.permitFees.set(permitId, { ...fee, locked: false });
    return { ok: true, value: true };
  }

  refundPermit(permitId: number, reason: string): Result<boolean> {
    if (this.caller !== this.state.authorityPrincipal) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    const fee = this.state.permitFees.get(permitId);
    if (!fee || !fee.paid || !fee.locked) {
      return { ok: false, value: ERR_REFUND_FAILED };
    }
    const refundAmount = fee.amount;
    this.stxTransfers.push({
      amount: refundAmount,
      from: this.state.authorityPrincipal!,
      to: fee.payer,
    });
    this.state.permitFees.set(permitId, { ...fee, paid: false, locked: false });
    this.state.permitRefunds.set(permitId, {
      amount: refundAmount,
      reason,
      refundedBy: this.caller,
    });
    return { ok: true, value: true };
  }

  getPaymentStatus(permitId: number): Result<any> {
    const fee = this.state.permitFees.get(permitId);
    if (!fee) {
      return { ok: false, value: ERR_FEE_NOT_SET };
    }
    return {
      ok: true,
      value: {
        paid: fee.paid,
        amount: fee.amount,
        currency: fee.currency,
        payer: fee.payer,
        expiresIn: fee.expiresIn,
        locked: fee.locked,
        paymentMethod: fee.paymentMethod,
      },
    };
  }

  isPaid(permitId: number): Result<boolean> {
    const fee = this.state.permitFees.get(permitId);
    return fee
      ? { ok: true, value: fee.paid }
      : { ok: false, value: ERR_FEE_NOT_SET };
  }
}

describe("PaymentProcessor", () => {
  let contract: PaymentProcessorMock;

  beforeEach(() => {
    contract = new PaymentProcessorMock();
    contract.reset();
  });

  it("sets authority successfully", () => {
    const result = contract.setAuthority("STAUTH");
    expect(result.ok).toBe(true);
    expect(contract.state.authorityPrincipal).toBe("STAUTH");
  });

  it("rejects authority overwrite", () => {
    contract.setAuthority("STAUTH");
    const result = contract.setAuthority("STNEW");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("configures payment window successfully", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    const result = contract.setPaymentConfig(50, 2000);
    expect(result.ok).toBe(true);
    expect(contract.state.paymentGracePeriod).toBe(50);
    expect(contract.state.paymentDeadlineBlocks).toBe(2000);
  });

  it("records fee with relative expiry", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    const result = contract.recordFee(1, 1500, "STX", "STX", 500);
    expect(result.ok).toBe(true);
    const fee = contract.state.permitFees.get(1);
    expect(fee?.expiresIn).toBe(500);
    expect(fee?.locked).toBe(false);
  });

  it("rejects duplicate fee record", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    contract.recordFee(1, 1500, "STX", "STX", 500);
    const result = contract.recordFee(1, 2000, "STX", "STX", 500);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_ALREADY_PAID);
  });

  it("provides full payment status", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    contract.recordFee(1, 1500, "STX", "STX", 500);
    const status = contract.getPaymentStatus(1);
    expect(status.ok).toBe(true);
    expect(status.value.expiresIn).toBe(500);
    expect(status.value.paymentMethod).toBe("STX");
    expect(status.value.paid).toBe(false);
  });

  it("is-paid returns correct state", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    contract.recordFee(1, 1500, "STX", "STX", 500);
    let result = contract.isPaid(1);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(false);

    // Simulate payment (for test only)
    const fee = contract.state.permitFees.get(1)!;
    contract.state.permitFees.set(1, { ...fee, paid: true });
    result = contract.isPaid(1);
    expect(result.value).toBe(true);
  });

  it("locks and unlocks payment (requires paid state)", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    contract.recordFee(1, 1500, "STX", "STX", 500);

    // Simulate payment
    const fee = contract.state.permitFees.get(1)!;
    contract.state.permitFees.set(1, { ...fee, paid: true });

    let result = contract.lockPayment(1);
    expect(result.ok).toBe(true);
    expect(contract.state.permitFees.get(1)?.locked).toBe(true);

    result = contract.unlockPayment(1);
    expect(result.ok).toBe(true);
    expect(contract.state.permitFees.get(1)?.locked).toBe(false);
  });

  it("refunds only when paid and locked", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    contract.recordFee(1, 1500, "STX", "STX", 500);

    const fee = contract.state.permitFees.get(1)!;
    contract.state.permitFees.set(1, { ...fee, paid: true, locked: true });

    const result = contract.refundPermit(1, "Application denied");
    expect(result.ok).toBe(true);
    expect(contract.stxTransfers.length).toBe(1);
    expect(contract.state.permitFees.get(1)?.paid).toBe(false);
    expect(contract.state.permitFees.get(1)?.locked).toBe(false);
  });

  it("rejects refund if not locked", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    contract.recordFee(1, 1500, "STX", "STX", 500);

    const fee = contract.state.permitFees.get(1)!;
    contract.state.permitFees.set(1, { ...fee, paid: true });

    const result = contract.refundPermit(1, "Not locked");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_REFUND_FAILED);
  });

  it("rejects non-authority actions", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STHACKER";

    const result = contract.lockPayment(1);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("parses Clarity types correctly", () => {
    const cv1 = stringUtf8CV("STX");
    const cv2 = uintCV(999);
    expect(cv1.value).toBe("STX");
    expect(cv2.value).toEqual(BigInt(999));
  });
});
