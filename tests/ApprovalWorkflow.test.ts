import { describe, it, expect, beforeEach } from "vitest";
import {
  stringUtf8CV,
  uintCV,
  principalCV,
  optionalCV,
  buffCV,
} from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_PERMIT_TYPE = 101;
const ERR_INVALID_APPLICANT = 102;
const ERR_INVALID_DETAILS = 103;
const ERR_INVALID_FEE = 104;
const ERR_INVALID_INSPECTION = 105;
const ERR_PERMIT_ALREADY_EXISTS = 106;
const ERR_PERMIT_NOT_FOUND = 107;
const ERR_INVALID_STATE = 108;
const ERR_INSPECTION_NOT_SCHEDULED = 109;
const ERR_FEE_NOT_PAID = 110;
const ERR_INVALID_APPROVAL = 111;
const ERR_INVALID_REJECTION = 112;
const ERR_MAX_PERMITS_EXCEEDED = 113;
const ERR_INVALID_LOCATION = 114;
const ERR_INVALID_DURATION = 115;
const ERR_INVALID_COMPLEXITY = 116;
const ERR_INVALID_INSPECTOR = 117;
const ERR_INVALID_EVIDENCE = 118;
const ERR_INVALID_UPDATE = 119;
const ERR_AUTHORITY_NOT_SET = 120;
const ERR_INVALID_STATUS = 122;
const ERR_INVALID_CURRENCY = 123;
const ERR_INVALID_AMOUNT = 124;

interface Permit {
  applicant: string;
  permitType: string;
  details: string;
  location: string;
  duration: number;
  complexity: number;
  state: string;
  feeAmount: number;
  inspector: string | null;
  evidenceHash: Buffer | null;
  currency: string;
  status: boolean;
}

interface PermitUpdate {
  updateState: string;
  updater: string;
  note: string;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class ApprovalWorkflowMock {
  state: {
    nextPermitId: number;
    maxPermits: number;
    authorityPrincipal: string | null;
    permits: Map<number, Permit>;
    permitUpdates: Map<number, PermitUpdate>;
    permitFees: Map<number, number>;
  } = {
    nextPermitId: 0,
    maxPermits: 10000,
    authorityPrincipal: null,
    permits: new Map(),
    permitUpdates: new Map(),
    permitFees: new Map(),
  };
  caller: string = "ST1APPLICANT";
  stxTransfers: Array<{ amount: number; from: string; to: string }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextPermitId: 0,
      maxPermits: 10000,
      authorityPrincipal: null,
      permits: new Map(),
      permitUpdates: new Map(),
      permitFees: new Map(),
    };
    this.caller = "ST1APPLICANT";
    this.stxTransfers = [];
  }

  setAuthority(auth: string): Result<boolean> {
    if (auth === "SP000000000000000000002Q6VF78") {
      return { ok: false, value: ERR_INVALID_APPLICANT };
    }
    if (this.state.authorityPrincipal !== null) {
      return { ok: false, value: ERR_AUTHORITY_NOT_SET };
    }
    this.state.authorityPrincipal = auth;
    return { ok: true, value: true };
  }

  submitApplication(
    permitType: string,
    details: string,
    location: string,
    duration: number,
    complexity: number,
    currency: string
  ): Result<number> {
    if (this.state.nextPermitId >= this.state.maxPermits) {
      return { ok: false, value: ERR_MAX_PERMITS_EXCEEDED };
    }
    if (!["building", "business", "environmental"].includes(permitType)) {
      return { ok: false, value: ERR_INVALID_PERMIT_TYPE };
    }
    if (!details || details.length > 256) {
      return { ok: false, value: ERR_INVALID_DETAILS };
    }
    if (!location || location.length > 100) {
      return { ok: false, value: ERR_INVALID_LOCATION };
    }
    if (duration <= 0 || duration > 365) {
      return { ok: false, value: ERR_INVALID_DURATION };
    }
    if (complexity < 1 || complexity > 5) {
      return { ok: false, value: ERR_INVALID_COMPLEXITY };
    }
    if (!["STX", "USD"].includes(currency)) {
      return { ok: false, value: ERR_INVALID_CURRENCY };
    }
    if (!this.state.authorityPrincipal) {
      return { ok: false, value: ERR_AUTHORITY_NOT_SET };
    }
    const id = this.state.nextPermitId;
    this.state.permits.set(id, {
      applicant: this.caller,
      permitType,
      details,
      location,
      duration,
      complexity,
      state: "submitted",
      feeAmount: 0,
      inspector: null,
      evidenceHash: null,
      currency,
      status: true,
    });
    this.state.nextPermitId++;
    return { ok: true, value: id };
  }

  setFee(permitId: number, fee: number): Result<boolean> {
    const permit = this.state.permits.get(permitId);
    if (!permit) {
      return { ok: false, value: ERR_PERMIT_NOT_FOUND };
    }
    if (permit.applicant !== this.caller) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    if (fee <= 0) {
      return { ok: false, value: ERR_INVALID_FEE };
    }
    this.state.permitFees.set(permitId, fee);
    return { ok: true, value: true };
  }

  payFee(permitId: number, amount: number): Result<boolean> {
    const permit = this.state.permits.get(permitId);
    if (!permit) {
      return { ok: false, value: ERR_PERMIT_NOT_FOUND };
    }
    if (permit.applicant !== this.caller) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    const fee = this.state.permitFees.get(permitId);
    if (fee === undefined) {
      return { ok: false, value: ERR_INVALID_FEE };
    }
    if (amount < fee) {
      return { ok: false, value: ERR_INVALID_AMOUNT };
    }
    if (!this.state.authorityPrincipal) {
      return { ok: false, value: ERR_AUTHORITY_NOT_SET };
    }
    this.stxTransfers.push({
      amount,
      from: this.caller,
      to: this.state.authorityPrincipal,
    });
    const updatedPermit = { ...permit, feeAmount: amount };
    this.state.permits.set(permitId, updatedPermit);
    return { ok: true, value: true };
  }

  scheduleInspection(permitId: number, inspector: string): Result<boolean> {
    const permit = this.state.permits.get(permitId);
    if (!permit) {
      return { ok: false, value: ERR_PERMIT_NOT_FOUND };
    }
    if (permit.state !== "under-review") {
      return { ok: false, value: ERR_INVALID_STATE };
    }
    if (inspector === "SP000000000000000000002Q6VF78") {
      return { ok: false, value: ERR_INVALID_INSPECTOR };
    }
    const updatedPermit = {
      ...permit,
      state: "inspection-scheduled",
      inspector,
    };
    this.state.permits.set(permitId, updatedPermit);
    return { ok: true, value: true };
  }

  recordInspection(
    permitId: number,
    evidence: Buffer,
    pass: boolean
  ): Result<boolean> {
    const permit = this.state.permits.get(permitId);
    if (!permit) {
      return { ok: false, value: ERR_PERMIT_NOT_FOUND };
    }
    if (permit.state !== "inspection-scheduled") {
      return { ok: false, value: ERR_INVALID_STATE };
    }
    if (evidence.length !== 32) {
      return { ok: false, value: ERR_INVALID_EVIDENCE };
    }
    const updatedPermit = {
      ...permit,
      state: pass ? "inspected" : "rejected",
      evidenceHash: evidence,
      status: pass,
    };
    this.state.permits.set(permitId, updatedPermit);
    return { ok: true, value: true };
  }

  approvePermit(permitId: number): Result<boolean> {
    const permit = this.state.permits.get(permitId);
    if (!permit) {
      return { ok: false, value: ERR_PERMIT_NOT_FOUND };
    }
    if (this.caller !== this.state.authorityPrincipal) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    if (permit.state !== "inspected") {
      return { ok: false, value: ERR_INVALID_STATE };
    }
    const updatedPermit = { ...permit, state: "approved" };
    this.state.permits.set(permitId, updatedPermit);
    return { ok: true, value: true };
  }

  rejectPermit(permitId: number, note: string): Result<boolean> {
    const permit = this.state.permits.get(permitId);
    if (!permit) {
      return { ok: false, value: ERR_PERMIT_NOT_FOUND };
    }
    if (this.caller !== this.state.authorityPrincipal) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    if (!["inspected", "under-review"].includes(permit.state)) {
      return { ok: false, value: ERR_INVALID_STATE };
    }
    const updatedPermit = { ...permit, state: "rejected", status: false };
    this.state.permits.set(permitId, updatedPermit);
    this.state.permitUpdates.set(permitId, {
      updateState: "rejected",
      updater: this.caller,
      note,
    });
    return { ok: true, value: true };
  }

  finalizePermit(permitId: number): Result<boolean> {
    const permit = this.state.permits.get(permitId);
    if (!permit) {
      return { ok: false, value: ERR_PERMIT_NOT_FOUND };
    }
    if (!["approved", "rejected"].includes(permit.state)) {
      return { ok: false, value: ERR_INVALID_STATE };
    }
    const updatedPermit = { ...permit, state: "finalized" };
    this.state.permits.set(permitId, updatedPermit);
    return { ok: true, value: true };
  }

  updatePermitState(permitId: number, newState: string): Result<boolean> {
    const permit = this.state.permits.get(permitId);
    if (!permit) {
      return { ok: false, value: ERR_PERMIT_NOT_FOUND };
    }
    if (this.caller !== this.state.authorityPrincipal) {
      return { ok: false, value: ERR_NOT_AUTHORIZED };
    }
    if (
      ![
        "submitted",
        "under-review",
        "inspection-scheduled",
        "inspected",
        "approved",
        "rejected",
        "finalized",
      ].includes(newState)
    ) {
      return { ok: false, value: ERR_INVALID_STATE };
    }
    const updatedPermit = { ...permit, state: newState };
    this.state.permits.set(permitId, updatedPermit);
    this.state.permitUpdates.set(permitId, {
      updateState: newState,
      updater: this.caller,
      note: "",
    });
    return { ok: true, value: true };
  }

  getPermit(permitId: number): Permit | null {
    return this.state.permits.get(permitId) || null;
  }

  getPermitCount(): Result<number> {
    return { ok: true, value: this.state.nextPermitId };
  }

  checkPermitStatus(permitId: number): Result<boolean> {
    const permit = this.state.permits.get(permitId);
    if (!permit) {
      return { ok: false, value: ERR_PERMIT_NOT_FOUND };
    }
    return { ok: true, value: permit.status };
  }
}

describe("ApprovalWorkflow", () => {
  let contract: ApprovalWorkflowMock;

  beforeEach(() => {
    contract = new ApprovalWorkflowMock();
    contract.reset();
  });

  it("sets authority successfully", () => {
    const result = contract.setAuthority("STAUTH");
    expect(result.ok).toBe(true);
    expect(contract.state.authorityPrincipal).toBe("STAUTH");
  });

  it("rejects invalid authority", () => {
    const result = contract.setAuthority("SP000000000000000000002Q6VF78");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_APPLICANT);
  });

  it("submits application successfully", () => {
    contract.setAuthority("STAUTH");
    const result = contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    const permit = contract.getPermit(0);
    expect(permit?.permitType).toBe("building");
    expect(permit?.details).toBe("Details here");
    expect(permit?.location).toBe("Location X");
    expect(permit?.duration).toBe(180);
    expect(permit?.complexity).toBe(3);
    expect(permit?.state).toBe("submitted");
    expect(permit?.currency).toBe("STX");
    expect(permit?.status).toBe(true);
  });

  it("rejects submission without authority", () => {
    const result = contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_AUTHORITY_NOT_SET);
  });

  it("rejects invalid permit type", () => {
    contract.setAuthority("STAUTH");
    const result = contract.submitApplication(
      "invalid",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_PERMIT_TYPE);
  });

  it("rejects invalid details", () => {
    contract.setAuthority("STAUTH");
    const result = contract.submitApplication(
      "building",
      "",
      "Location X",
      180,
      3,
      "STX"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_DETAILS);
  });

  it("rejects invalid location", () => {
    contract.setAuthority("STAUTH");
    const result = contract.submitApplication(
      "building",
      "Details here",
      "",
      180,
      3,
      "STX"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_LOCATION);
  });

  it("rejects invalid duration", () => {
    contract.setAuthority("STAUTH");
    const result = contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      0,
      3,
      "STX"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_DURATION);
  });

  it("rejects invalid complexity", () => {
    contract.setAuthority("STAUTH");
    const result = contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      0,
      "STX"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_COMPLEXITY);
  });

  it("rejects invalid currency", () => {
    contract.setAuthority("STAUTH");
    const result = contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "INVALID"
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_CURRENCY);
  });

  it("sets fee successfully", () => {
    contract.setAuthority("STAUTH");
    contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    const result = contract.setFee(0, 500);
    expect(result.ok).toBe(true);
    expect(contract.state.permitFees.get(0)).toBe(500);
  });

  it("rejects set fee for non-existent permit", () => {
    contract.setAuthority("STAUTH");
    const result = contract.setFee(99, 500);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_PERMIT_NOT_FOUND);
  });

  it("rejects set fee by non-applicant", () => {
    contract.setAuthority("STAUTH");
    contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    contract.caller = "STOTHER";
    const result = contract.setFee(0, 500);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("rejects invalid fee", () => {
    contract.setAuthority("STAUTH");
    contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    const result = contract.setFee(0, 0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_FEE);
  });

  it("pays fee successfully", () => {
    contract.setAuthority("STAUTH");
    contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    contract.setFee(0, 500);
    const result = contract.payFee(0, 500);
    expect(result.ok).toBe(true);
    const permit = contract.getPermit(0);
    expect(permit?.feeAmount).toBe(500);
    expect(contract.stxTransfers).toEqual([
      { amount: 500, from: "ST1APPLICANT", to: "STAUTH" },
    ]);
  });

  it("rejects pay fee for non-existent permit", () => {
    contract.setAuthority("STAUTH");
    const result = contract.payFee(99, 500);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_PERMIT_NOT_FOUND);
  });

  it("rejects pay fee by non-applicant", () => {
    contract.setAuthority("STAUTH");
    contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    contract.setFee(0, 500);
    contract.caller = "STOTHER";
    const result = contract.payFee(0, 500);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("rejects pay fee without set fee", () => {
    contract.setAuthority("STAUTH");
    contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    const result = contract.payFee(0, 500);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_FEE);
  });

  it("rejects insufficient pay amount", () => {
    contract.setAuthority("STAUTH");
    contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    contract.setFee(0, 500);
    const result = contract.payFee(0, 400);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_AMOUNT);
  });

  it("schedules inspection successfully", () => {
    contract.setAuthority("STAUTH");
    contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    contract.caller = "STAUTH";
    contract.updatePermitState(0, "under-review");
    contract.caller = "ST1APPLICANT";
    const result = contract.scheduleInspection(0, "STINSPECTOR");
    expect(result.ok).toBe(true);
    const permit = contract.getPermit(0);
    expect(permit?.state).toBe("inspection-scheduled");
    expect(permit?.inspector).toBe("STINSPECTOR");
  });

  it("rejects inspection scheduling in wrong state", () => {
    contract.setAuthority("STAUTH");
    contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    const result = contract.scheduleInspection(0, "STINSPECTOR");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_STATE);
  });

  it("records inspection pass", () => {
    contract.setAuthority("STAUTH");
    contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    contract.caller = "STAUTH";
    contract.updatePermitState(0, "under-review");
    contract.caller = "ST1APPLICANT";
    contract.scheduleInspection(0, "STINSPECTOR");
    const evidence = Buffer.alloc(32, 1);
    const result = contract.recordInspection(0, evidence, true);
    expect(result.ok).toBe(true);
    const permit = contract.getPermit(0);
    expect(permit?.state).toBe("inspected");
    expect(permit?.status).toBe(true);
    expect(permit?.evidenceHash).toEqual(evidence);
  });

  it("records inspection fail", () => {
    contract.setAuthority("STAUTH");
    contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    contract.caller = "STAUTH";
    contract.updatePermitState(0, "under-review");
    contract.caller = "ST1APPLICANT";
    contract.scheduleInspection(0, "STINSPECTOR");
    const evidence = Buffer.alloc(32, 1);
    const result = contract.recordInspection(0, evidence, false);
    expect(result.ok).toBe(true);
    const permit = contract.getPermit(0);
    expect(permit?.state).toBe("rejected");
    expect(permit?.status).toBe(false);
  });

  it("rejects inspection record in wrong state", () => {
    contract.setAuthority("STAUTH");
    contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    const evidence = Buffer.alloc(32, 1);
    const result = contract.recordInspection(0, evidence, true);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_STATE);
  });

  it("rejects approval in wrong state", () => {
    contract.setAuthority("STAUTH");
    contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    contract.caller = "STAUTH";
    const result = contract.approvePermit(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_STATE);
  });

  it("finalizes approved permit", () => {
    contract.setAuthority("STAUTH");
    contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    contract.caller = "STAUTH";
    contract.updatePermitState(0, "approved");
    const result = contract.finalizePermit(0);
    expect(result.ok).toBe(true);
    const permit = contract.getPermit(0);
    expect(permit?.state).toBe("finalized");
  });

  it("finalizes rejected permit", () => {
    contract.setAuthority("STAUTH");
    contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    contract.caller = "STAUTH";
    contract.updatePermitState(0, "rejected");
    const result = contract.finalizePermit(0);
    expect(result.ok).toBe(true);
    const permit = contract.getPermit(0);
    expect(permit?.state).toBe("finalized");
  });

  it("rejects finalize in wrong state", () => {
    contract.setAuthority("STAUTH");
    contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    const result = contract.finalizePermit(0);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INVALID_STATE);
  });

  it("updates permit state by authority", () => {
    contract.setAuthority("STAUTH");
    contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    contract.caller = "STAUTH";
    const result = contract.updatePermitState(0, "under-review");
    expect(result.ok).toBe(true);
    const permit = contract.getPermit(0);
    expect(permit?.state).toBe("under-review");
  });

  it("rejects state update by non-authority", () => {
    contract.setAuthority("STAUTH");
    contract.submitApplication(
      "building",
      "Details here",
      "Location X",
      180,
      3,
      "STX"
    );
    const result = contract.updatePermitState(0, "under-review");
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_NOT_AUTHORIZED);
  });

  it("returns correct permit count", () => {
    contract.setAuthority("STAUTH");
    contract.submitApplication("building", "D1", "L1", 100, 2, "STX");
    contract.submitApplication("business", "D2", "L2", 200, 4, "USD");
    const result = contract.getPermitCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("rejects check status for non-existent permit", () => {
    const result = contract.checkPermitStatus(99);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_PERMIT_NOT_FOUND);
  });
});
