import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The real /api/submit route against a recording fake database: what a
 * Reimbursement saves, that it is marked, and that it stays inert until the
 * owner switches it on. Nothing here touches a real database or Blob. */
const state = vi.hoisted(() => ({
  inserts: [] as Array<{ table: unknown; values: unknown }>,
  transactions: 0,
  dbTouched: 0,
}));

vi.mock("@/lib/db", async () => {
  const schema = await vi.importActual<typeof import("@/lib/db/schema")>("@/lib/db/schema");
  const tx = {
    insert: (table: unknown) => ({
      values: (values: unknown) => {
        state.inserts.push({ table, values });
        const result = table === schema.paymentAdvices ? [{ id: "advice-1" }] : [];
        const node: Record<string, unknown> = {
          returning: async () => result,
          onConflictDoUpdate: async () => undefined,
        };
        node.then = (resolve: (value: unknown) => unknown) => Promise.resolve(undefined).then(resolve);
        return node;
      },
    }),
    update: () => ({ set: () => ({ where: async () => undefined }) }),
    select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }),
  };
  return {
    db: {
      transaction: async (callback: (client: typeof tx) => unknown) => { state.dbTouched += 1; state.transactions += 1; return callback(tx); },
      select: () => { state.dbTouched += 1; return { from: () => ({ where: () => ({ limit: async () => [{ authorityName: "Head Admin", email: null }] }) }) }; },
    },
  };
});
vi.mock("@vercel/blob", () => ({ del: vi.fn(async () => undefined) }));
vi.mock("@/lib/attachments/verify-uploaded", () => ({ verifyUploadedAttachments: async () => null }));
vi.mock("@/lib/email/notify", () => ({ notifyAuthorityApproval: vi.fn(), notifySubmissionConfirmation: vi.fn() }));
vi.mock("@/lib/advice/vendor-check", () => ({ isActiveVendor: async () => false }));
vi.mock("@/lib/advice/vendor-bank-accounts", () => ({ captureVendorBankAccount: vi.fn(async () => { throw new Error("vendor bank must not be captured for a reimbursement"); }) }));
vi.mock("@/lib/serial", async () => {
  const actual = await vi.importActual<typeof import("@/lib/serial")>("@/lib/serial");
  return {
    ...actual,
    allocateSerialNumber: async () => ({ serialNo: "MCCIA/2026-27/0100" }),
    allocateCashVoucherNumber: async () => "CASH/MCCIA/2026-27/0007",
    allocateAdvanceNumber: async () => "ADV/MCCIA/2026-27/0001",
  };
});

import { auditLog, cashVoucherItems, paymentAdvices, reimbursements, attachments } from "@/lib/db/schema";
import { POST } from "../../app/api/submit/route";

const ITEM_A = "22222222-2222-4222-8222-222222222222";
const ITEM_B = "33333333-3333-4333-8333-333333333333";
const items = [
  { clientKey: ITEM_A, description: "Taxi to client office", amount: 100.25 },
  { clientKey: ITEM_B, description: "Printing", amount: 50.25 },
];
const bills = [ITEM_A, ITEM_B].map((key, index) => ({
  docType: "CASH_VOUCHER_BILL", fileName: `bill-${index}.pdf`, blobPathname: `pending-uploads/batch/bill-${index}.pdf`,
  blobUrl: `https://blob.example.test/bill-${index}.pdf`, sizeBytes: 1000, cashVoucherItemKey: key,
}));

function request(fields: Record<string, string>) {
  const form = new FormData();
  const base: Record<string, string> = {
    submittedByName: "Priya Sharma", submittedByEmail: "priya@example.com", submittedByDepartment: "ADMIN",
    submittedByDepartmentOption: "ADMIN", branch: "SB Road Office", recommendingAuthorityId: "11111111-1111-4111-8111-111111111111",
    payeeName: "Priya Sharma", payeeEmail: "priya@example.com", formDate: "2026-07-21",
    cashVoucherItems: JSON.stringify(items), amount: "150.5", uploadedAttachments: JSON.stringify(bills),
  };
  for (const [key, value] of Object.entries({ ...base, ...fields })) form.set(key, value);
  return new NextRequest("http://localhost/api/submit", { method: "POST", body: form });
}
const insertedInto = (table: unknown) => state.inserts.filter((entry) => entry.table === table);

describe("POST /api/submit for a Reimbursement", () => {
  beforeEach(() => { state.inserts = []; state.transactions = 0; state.dbTouched = 0; });
  afterEach(() => vi.unstubAllEnvs());

  it("production, switch off: the form does not exist yet (404) and nothing is read or written", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("REIMBURSEMENT_ENABLED", "");
    const response = await POST(request({ isReimbursement: "true", paymentMode: "CASH" }));
    expect(response.status).toBe(404);
    expect(state.dbTouched).toBe(0);
  });

  it("development, switch off: a valid form is answered as a preview and nothing is saved or touched", async () => {
    vi.stubEnv("REIMBURSEMENT_ENABLED", "");
    const response = await POST(request({ isReimbursement: "true", paymentMode: "NEFT" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ previewOnly: true });
    expect(state.dbTouched).toBe(0);
    expect(state.inserts).toHaveLength(0);
  });

  it("an invalid reimbursement is still rejected before anything else, preview or not", async () => {
    vi.stubEnv("REIMBURSEMENT_ENABLED", "");
    const response = await POST(request({ isReimbursement: "true", paymentMode: "CASH", amount: "1" }));
    expect(response.status).toBe(400);
  });

  it("is never an Advance and never a new vendor request", async () => {
    vi.stubEnv("REIMBURSEMENT_ENABLED", "true");
    expect((await POST(request({ isReimbursement: "true", paymentMode: "CASH", isAdvance: "true" }))).status).toBe(400);
    expect(state.inserts).toHaveLength(0);
  });

  it("switch on, Cash: saved like a Cash Payment Voucher (its own number, expense lines) and marked as a reimbursement", async () => {
    vi.stubEnv("REIMBURSEMENT_ENABLED", "true");
    const response = await POST(request({ isReimbursement: "true", paymentMode: "CASH" }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({ serialNo: "CASH/MCCIA/2026-27/0007", cashVoucherNo: "CASH/MCCIA/2026-27/0007", advanceNo: null, id: "advice-1" });

    const advice = insertedInto(paymentAdvices)[0].values as Record<string, unknown>;
    expect(advice).toMatchObject({ paymentMode: "CASH", isAdvance: false, basicAmount: null, gstAmount: null, natureOfExpenditure: "Taxi to client office; Printing" });
    expect(insertedInto(cashVoucherItems)[0].values).toHaveLength(2);
    expect(insertedInto(attachments)[0].values).toHaveLength(2);
    expect(insertedInto(reimbursements)).toEqual([{ table: reimbursements, values: { paymentAdviceId: "advice-1" } }]);
    expect(insertedInto(auditLog)[0].values).toMatchObject({ paymentAdviceId: "advice-1", action: "SUBMITTED" });
  });

  it("switch on, Online: saved as a NEFT Payment Advice with the expense lines, no vendor, no Basic/GST, no vendor bank capture, and marked", async () => {
    vi.stubEnv("REIMBURSEMENT_ENABLED", "true");
    const response = await POST(request({ isReimbursement: "true", paymentMode: "NEFT" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ serialNo: "MCCIA/2026-27/0100", cashVoucherNo: null, advanceNo: null, id: "advice-1" });

    const advice = insertedInto(paymentAdvices)[0].values as Record<string, unknown>;
    expect(advice).toMatchObject({ paymentMode: "NEFT", isAdvance: false, basicAmount: null, gstAmount: null, natureOfExpenditure: "Taxi to client office; Printing", amount: "150.50" });
    expect(insertedInto(cashVoucherItems)[0].values).toHaveLength(2);
    expect(insertedInto(reimbursements)).toHaveLength(1);
  });

  it("the marker is written in the same transaction as the advice, so a failure saves neither", async () => {
    vi.stubEnv("REIMBURSEMENT_ENABLED", "true");
    await POST(request({ isReimbursement: "true", paymentMode: "CASH" }));
    expect(state.transactions).toBe(1);
    const order = state.inserts.map((entry) => entry.table);
    expect(order.indexOf(paymentAdvices)).toBeLessThan(order.indexOf(reimbursements));
  });

  it("takes up to 20 expense rows (each with its own bill) for a reimbursement, but a Cash Payment Voucher stays at 10", async () => {
    vi.stubEnv("REIMBURSEMENT_ENABLED", "true");
    const many = (count: number) => {
      const keys = Array.from({ length: count }, (_, index) => `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`);
      return {
        cashVoucherItems: JSON.stringify(keys.map((clientKey, index) => ({ clientKey, description: `Expense ${index + 1}`, amount: 10 }))),
        amount: String(count * 10),
        uploadedAttachments: JSON.stringify(keys.map((cashVoucherItemKey, index) => ({
          docType: "CASH_VOUCHER_BILL", fileName: `bill-${index}.pdf`, blobPathname: `pending-uploads/batch/bill-${index}.pdf`,
          blobUrl: `https://blob.example.test/bill-${index}.pdf`, sizeBytes: 1000, cashVoucherItemKey,
        }))),
      };
    };
    for (const paymentMode of ["CASH", "NEFT"]) {
      state.inserts = [];
      expect((await POST(request({ isReimbursement: "true", paymentMode, ...many(20) }))).status).toBe(200);
      expect(insertedInto(cashVoucherItems)[0].values).toHaveLength(20);
      expect(insertedInto(attachments)[0].values).toHaveLength(20);
      expect((await POST(request({ isReimbursement: "true", paymentMode, ...many(21) }))).status).toBe(400);
    }
    state.inserts = [];
    expect((await POST(request({ paymentMode: "CASH", ...many(11) }))).status).toBe(400);
    expect(state.inserts).toHaveLength(0);
  });

  describe("Other Documents", () => {
    const other = (index: number, docType = "OTHER") => ({
      docType, fileName: `supporting-${index}.pdf`, blobPathname: `pending-uploads/batch/supporting-${index}.pdf`,
      blobUrl: `https://blob.example.test/supporting-${index}.pdf`, sizeBytes: 2000,
    });
    const withOthers = (count: number, docType = "OTHER") => ({ uploadedAttachments: JSON.stringify([...bills, ...Array.from({ length: count }, (_, index) => other(index + 1, docType))]) });

    it("saves up to 5 Other Documents next to the per-expense bills, for both Cash and Online", async () => {
      vi.stubEnv("REIMBURSEMENT_ENABLED", "true");
      for (const paymentMode of ["CASH", "NEFT"]) {
        state.inserts = [];
        expect((await POST(request({ isReimbursement: "true", paymentMode, ...withOthers(5) }))).status, paymentMode).toBe(200);
        const saved = insertedInto(attachments)[0].values as Array<{ docType: string; fileName: string }>;
        expect(saved).toHaveLength(7);
        expect(saved.filter((row) => row.docType === "OTHER").map((row) => row.fileName)).toEqual(["supporting-1.pdf", "supporting-2.pdf", "supporting-3.pdf", "supporting-4.pdf", "supporting-5.pdf"]);
        expect(saved.filter((row) => row.docType === "CASH_VOUCHER_BILL")).toHaveLength(2);
      }
    });

    it("is optional: a reimbursement with only its bills still saves", async () => {
      vi.stubEnv("REIMBURSEMENT_ENABLED", "true");
      expect((await POST(request({ isReimbursement: "true", paymentMode: "CASH", ...withOthers(0) }))).status).toBe(200);
      expect(insertedInto(attachments)[0].values).toHaveLength(2);
    });

    it("refuses a sixth Other Document, and saves nothing", async () => {
      vi.stubEnv("REIMBURSEMENT_ENABLED", "true");
      for (const paymentMode of ["CASH", "NEFT"]) {
        const response = await POST(request({ isReimbursement: "true", paymentMode, ...withOthers(6) }));
        expect(response.status, paymentMode).toBe(400);
        expect((await response.json()).error).toContain('At most 5 "Other" files');
      }
      expect(state.inserts).toHaveLength(0);
    });

    it("a Cash Payment Voucher keeps its limit of 3 Other Documents", async () => {
      vi.stubEnv("REIMBURSEMENT_ENABLED", "true");
      expect((await POST(request({ paymentMode: "CASH", ...withOthers(3) }))).status).toBe(200);
      state.inserts = [];
      const response = await POST(request({ paymentMode: "CASH", ...withOthers(4) }));
      expect(response.status).toBe(400);
      expect((await response.json()).error).toContain('At most 3 "Other" files');
      expect(state.inserts).toHaveLength(0);
    });

    it("still takes no Purchase Order or Delivery Challan", async () => {
      vi.stubEnv("REIMBURSEMENT_ENABLED", "true");
      for (const docType of ["PURCHASE_ORDER", "DELIVERY_CHALLAN"]) {
        expect((await POST(request({ isReimbursement: "true", paymentMode: "NEFT", ...withOthers(1, docType) }))).status, docType).toBe(400);
      }
      expect(state.inserts).toHaveLength(0);
    });
  });

  it("an ordinary Cash Payment Voucher is unchanged: lines saved, and no marker even with the switch on", async () => {
    vi.stubEnv("REIMBURSEMENT_ENABLED", "true");
    const response = await POST(request({ paymentMode: "CASH" }));
    expect(response.status).toBe(200);
    expect(insertedInto(cashVoucherItems)).toHaveLength(1);
    expect(insertedInto(reimbursements)).toHaveLength(0);
  });
});
