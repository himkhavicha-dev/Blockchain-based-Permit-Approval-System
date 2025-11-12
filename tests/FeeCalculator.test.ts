// tests/FeeCalculator.test.ts
import { describe, it, expect, beforeEach } from "vitest";
import { stringUtf8CV, uintCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_PERMIT_TYPE = 101;
const ERR_INVALID_COMPLEXITY = 102;
const ERR_INVALID_DURATION = 103;
const ERR_INVALID_BASE_FEE = 104;
const ERR_INVALID_MULTIPLIER = 105;
const ERR_INVALID_CURRENCY = 106;
const ERR_PERMIT_NOT_FOUND = 107;
const ERR_FEE_NOT_SET = 108;
const ERR_INVALID_FEE_STRUCTURE = 109;

interface Result<T> {
  ok: boolean;
  value: T;
}

class FeeCalculatorMock {
  state: {
    authorityPrincipal: string | null;
    baseFees: Map<string, number>;
    complexityMultipliers: Map<number, number>;
    durationFactors: Map<number, number>;
  } = {
    authorityPrincipal: null,
    baseFees: new Map(),
    complexityMultipliers: new Map(),
    durationFactors: new Map(),
  };
  caller: string = "STADMIN";

  reset() {
    this.state = {
      authorityPrincipal: null,
      baseFees: new Map(),
      complexityMultipliers: new Map(),
      durationFactors: new Map(),
    };
    this.caller = "STADMIN";
  }

  setAuthority(newAuth: string): Result<boolean> {
    if (this.state.authorityPrincipal !== null) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    this.state.authorityPrincipal = newAuth;
    return { ok: true, value: true };
  }

  setBaseFee(permitType: string, fee: number): Result<boolean> {
    if (this.caller !== this.state.authorityPrincipal) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    if (!["building", "business", "environmental"].includes(permitType)) {
      return { ok: false, value: ERR_INVALID_PERMIT_TYPE };
    }
    if (fee <= 0) {
      return { ok: false, value: ERR_INVALID_BASE_FEE };
    }
    this.state.baseFees.set(permitType, fee);
    return { ok: true, value: true };
  }

  setComplexityMultiplier(level: number, multiplier: number): Result<boolean> {
    if (this.caller !== this.state.authorityPrincipal) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    if (level < 1 || level > 5) {
      return { ok: false, value: ERR_INVALID_COMPLEXITY };
    }
    if (multiplier < 100 || multiplier > 500) {
      return { ok: false, value: ERR_INVALID_MULTIPLIER };
    }
    this.state.complexityMultipliers.set(level, multiplier);
    return { ok: true, value: true };
  }

  setDurationFactor(days: number, factor: number): Result<boolean> {
    if (this.caller !== this.state.authorityPrincipal) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    if (days <= 0 || days > 365) {
      return { ok: false, value: ERR_INVALID_DURATION };
    }
    if (factor < 100 || factor > 500) {
      return { ok: false, value: ERR_INVALID_MULTIPLIER };
    }
    this.state.durationFactors.set(days, factor);
    return { ok: true, value: true };
  }

  calculateFee(
    permitType: string,
    complexity: number,
    duration: number
  ): Result<number> {
    const base = this.state.baseFees.get(permitType);
    const mult = this.state.complexityMultipliers.get(complexity);
    const factor = this.state.durationFactors.get(duration);
    if (!base || !mult || !factor) {
      return { ok: false, value: ERR_FEE_NOT_SET };
    }
    const final = Math.floor((base * mult * factor) / 10000);
    return { ok: true, value: final };
  }

  getFeeBreakdown(permitType: string, complexity: number, duration: number) {
    const base = this.state.baseFees.get(permitType);
    const mult = this.state.complexityMultipliers.get(complexity);
    const factor = this.state.durationFactors.get(duration);
    const calculated =
      base && mult && factor
        ? Math.floor((base * mult * factor) / 10000)
        : null;
    return {
      base,
      complexityMultiplier: mult,
      durationFactor: factor,
      calculated,
    };
  }
}

describe("FeeCalculator", () => {
  let contract: FeeCalculatorMock;

  beforeEach(() => {
    contract = new FeeCalculatorMock();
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

  it("sets base fee successfully", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    const result = contract.setBaseFee("building", 1000);
    expect(result.ok).toBe(true);
    expect(contract.state.baseFees.get("building")).toBe(1000);
  });

  it("rejects base fee by non-authority", () => {
    contract.setAuthority("STAUTH");
    const result = contract.setBaseFee("building", 1000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("rejects invalid permit type", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    const result = contract.setBaseFee("invalid", 1000);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_PERMIT_TYPE);
  });

  it("rejects zero base fee", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    const result = contract.setBaseFee("building", 0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_BASE_FEE);
  });

  it("sets complexity multiplier successfully", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    const result = contract.setComplexityMultiplier(3, 250);
    expect(result.ok).toBe(true);
    expect(contract.state.complexityMultipliers.get(3)).toBe(250);
  });

  it("rejects invalid complexity level", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    const result = contract.setComplexityMultiplier(6, 250);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_COMPLEXITY);
  });

  it("rejects invalid multiplier range", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    const result = contract.setComplexityMultiplier(3, 50);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_MULTIPLIER);
  });

  it("sets duration factor successfully", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    const result = contract.setDurationFactor(180, 300);
    expect(result.ok).toBe(true);
    expect(contract.state.durationFactors.get(180)).toBe(300);
  });

  it("rejects invalid duration", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    const result = contract.setDurationFactor(0, 300);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_DURATION);
  });

  it("rejects calculation with missing base fee", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    contract.setComplexityMultiplier(3, 250);
    contract.setDurationFactor(180, 300);
    const result = contract.calculateFee("building", 3, 180);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_FEE_NOT_SET);
  });

  it("rejects calculation with missing multiplier", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    contract.setBaseFee("building", 1000);
    contract.setDurationFactor(180, 300);
    const result = contract.calculateFee("building", 3, 180);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_FEE_NOT_SET);
  });

  it("rejects calculation with missing factor", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    contract.setBaseFee("building", 1000);
    contract.setComplexityMultiplier(3, 250);
    const result = contract.calculateFee("building", 3, 180);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_FEE_NOT_SET);
  });

  it("handles partial breakdown gracefully", () => {
    contract.setAuthority("STAUTH");
    contract.caller = "STAUTH";
    contract.setBaseFee("environmental", 1500);
    const breakdown = contract.getFeeBreakdown("environmental", 2, 30);
    expect(breakdown.base).toBe(1500);
    expect(breakdown.complexityMultiplier).toBeUndefined();
    expect(breakdown.durationFactor).toBeUndefined();
    expect(breakdown.calculated).toBeNull();
  });

  it("parses inputs with Clarity types", () => {
    const typeCv = stringUtf8CV("building");
    const levelCv = uintCV(3);
    expect(typeCv.value).toBe("building");
    expect(levelCv.value).toEqual(BigInt(3));
  });
});
