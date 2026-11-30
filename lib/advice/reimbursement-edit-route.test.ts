import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** Correcting and resubmitting a sent-back row through /api/edit/[token]: the
 * Reimbursement flag comes from the saved marker, never from the form, so a
 * normal Payment Advice or Cash Voucher can't be turned into one (to dodge
 * the vendor rules) and a reimbursement can't switch between Cash and Online
 * (which would move its reference number to the other series). */
const state = vi.hoisted(() => ({ marked: false, advice: {} as Record<string, unknown>, selects: 0, transactions: 0 }));

vi.mock("@/lib/reimbursement", () => ({ reimbursementIdsAmong: async (ids: string[]) => new Set(state.marked ? ids : []) }));
vi.mock("@/lib/db", () => ({
  db: {
    select: () => { state.selects += 1; return { from: () => ({ where: () => ({ limit: async () => [state.advice] }) }) }; },
    transaction: async () => { state.transactions += 1; },
  },
}));
vi.mock("@vercel/blob", () => ({ del: vi.fn(async () => undefined) }));
vi.mock("@/lib/attachments/verify-uploaded", () => ({ verifyUploadedAttachments: async () => null }));
vi.mock("@/lib/email/notify", () => ({ notifyAuthorityApproval: vi.fn() }));
vi.mock("@/lib/advice/vendor-check", () => ({ isActiveVendor: async () => false }));

import { POST } from "../../app/api/edit/[token]/route";

const ITEM = "22222222-2222-4222-8222-222222222222";
const items = [{ clientKey: ITEM, description: "Taxi", amount: 100 }];

function request(fields: Record<string, string>) {
  const form = new FormData();
  const base: Record<string, string> = {
    submittedByName: "Priya Sharma", submittedByEmail: "priya@example.com", submittedByDepartment: "ADMIN",
    submittedByDepartmentOption: "ADMIN", branch: "SB Road Office", recommendingAuthorityId: "11111111-1111-4111-8111-111111111111",
    payeeName: "Priya Sharma", payeeEmail: "priya@example.com", formDate: "2026-07-21",
    cashVoucherItems: JSON.stringify(items), amount: "100", uploadedAttachments: "[]",
  };
  for (const [key, value] of Object.entries({ ...base, ...fields })) form.set(key, value);
  return new NextRequest("http://localhost/api/edit/tok", { method: "POST", body: form });
}
const context = { params: Promise.resolve({ token: "tok" }) };

describe("POST /api/edit/[token] and the Reimbursement marker", () => {
  beforeEach(() => {
    state.marked = false;
    state.selects = 0;
    state.transactions = 0;
    state.advice = {
      id: "advice-1", status: "SENT_BACK", editToken: "tok", editTokenExpiresAt: new Date(Date.now() + 3_600_000),
      paymentMode: "CASH", isAdvance: false, serialNo: "CASH/MCCIA/2026-27/0007", cashVoucherNo: "CASH/MCCIA/2026-27/0007", financialYear: "2026-27", revisionCount: 0,
    };
  });

  it("refuses a form that claims to be a reimbursement when the saved row is not one", async () => {
    state.marked = false;
    const response = await POST(request({ isReimbursement: "true", paymentMode: "CASH" }), context);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid form data" });
    expect(state.transactions).toBe(0);
  });

  it("refuses a form that drops the flag from a saved reimbursement", async () => {
    state.marked = true;
    const response = await POST(request({ isReimbursement: "false", paymentMode: "CASH" }), context);
    expect(response.status).toBe(400);
    expect(state.transactions).toBe(0);
  });

  it("does not let a reimbursement change between Cash and Online", async () => {
    state.marked = true;
    const response = await POST(request({ isReimbursement: "true", paymentMode: "NEFT" }), context);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "The payment mode of a reimbursement cannot be changed." });
    expect(state.transactions).toBe(0);
  });

  it("is never an Advance or a new vendor request", async () => {
    state.marked = true;
    const response = await POST(request({ isReimbursement: "true", paymentMode: "CASH", isAdvance: "true" }), context);
    expect(response.status).toBe(400);
  });
});
