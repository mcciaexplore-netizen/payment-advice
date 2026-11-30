import { inflateSync } from "node:zlib";
import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { renderToStaticMarkup } from "react-dom/server";
import { useForm } from "react-hook-form";
import { describe, expect, it } from "vitest";
import { CashVoucherItemsField } from "@/components/form/CashVoucherItemsField";
import { CashVoucherDocument, type CashVoucherPdfData } from "@/lib/pdf/CashVoucherDocument";
import { PaymentAdviceDocument, type PaymentAdvicePdfData } from "@/lib/pdf/PaymentAdviceDocument";
import { validateAttachmentCounts, type UploadedAttachment } from "@/lib/attachments/client-upload";
import { maxExpensesFor, paymentAdviceFormSchema, type PaymentAdviceFormInput } from "@/lib/validation/payment-advice";

/** A Reimbursement may carry 20 expense rows (each with its own bill); a Cash
 * Payment Voucher stays at 10. */
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const rows = (count: number) => Array.from({ length: count }, (_, index) => ({ clientKey: uuid(index + 1), description: `Expense ${index + 1}`, amount: 10 }));
const submitter = {
  submittedByName: "Priya Sharma", submittedByEmail: "priya@example.com", submittedByDepartmentOption: "ADMIN" as const, submittedByDepartment: "ADMIN",
  branch: "SB Road Office" as const, recommendingAuthorityId: "11111111-1111-4111-8111-111111111111", payeeName: "Priya Sharma", formDate: "2026-07-21",
};
const issue = (value: unknown) => {
  const result = paymentAdviceFormSchema.safeParse(value);
  return result.success ? null : result.error.issues.find((entry) => entry.path[0] === "cashVoucherItems")?.message ?? null;
};
const submission = (count: number, over: Record<string, unknown>) => ({ ...submitter, cashVoucherItems: rows(count), amount: count * 10, ...over });

describe("expense row limits", () => {
  it("is 20 for a Reimbursement and 10 for a Cash Payment Voucher", () => {
    expect(maxExpensesFor(true)).toBe(20);
    expect(maxExpensesFor(false)).toBe(10);
  });

  it("validation: a Reimbursement takes 20 rows, Cash or Online, and refuses 21", () => {
    for (const paymentMode of ["CASH", "NEFT"] as const) {
      expect(issue(submission(20, { isReimbursement: true, paymentMode }))).toBeNull();
      expect(issue(submission(21, { isReimbursement: true, paymentMode }))).toBe("Maximum 20 expenses per submission");
    }
  });

  it("validation: a Cash Payment Voucher is still limited to 10 rows", () => {
    expect(issue(submission(10, { paymentMode: "CASH" }))).toBeNull();
    expect(issue(submission(11, { paymentMode: "CASH" }))).toBe("Maximum 10 expenses per submission");
    expect(issue(submission(20, { paymentMode: "CASH" }))).toBe("Maximum 10 expenses per submission");
  });

  it("bill files: one per row, up to the limit passed in (10 by default, 20 for a Reimbursement)", () => {
    const bills = (count: number) => rows(count).map((row, index) => ({
      docType: "CASH_VOUCHER_BILL", fileName: `b${index}.pdf`, blobPathname: `pending-uploads/x/b${index}.pdf`, blobUrl: `https://blob.example.test/b${index}.pdf`, sizeBytes: 10, cashVoucherItemKey: row.clientKey,
    })) as UploadedAttachment[];
    const group = (count: number) => ({ TAX_INVOICE: [], APPROVAL_BUDGET: [], PURCHASE_ORDER: [], DELIVERY_CHALLAN: [], OTHER: [], CASH_VOUCHER_BILL: bills(count) });
    expect(validateAttachmentCounts(group(10), false, undefined, "CASH")).toBeNull();
    expect(validateAttachmentCounts(group(11), false, undefined, "CASH")).toBe("At most 10 Cash Voucher bill files are allowed.");
    expect(validateAttachmentCounts(group(20), false, undefined, "CASH", 20)).toBeNull();
    expect(validateAttachmentCounts(group(21), false, undefined, "CASH", 20)).toBe("At most 20 Cash Voucher bill files are allowed.");
  });
});

describe("Add row button", () => {
  function Harness({ count, max }: { count: number; max?: number }) {
    const { register, control, formState: { errors } } = useForm<PaymentAdviceFormInput>({
      defaultValues: { cashVoucherItems: rows(count).map((row) => ({ ...row, billNo: "", amount: undefined as unknown as number })) },
    });
    return createElement(CashVoucherItemsField, { register, control, errors, filesByItem: {}, onFilesChange: () => undefined, onItemRemoved: () => undefined, maxBillDate: "2026-11-30", ...(max ? { maxExpenses: max } : {}) });
  }
  const html = (count: number, max?: number) => renderToStaticMarkup(createElement(Harness, { count, max }));

  it("Cash Voucher (default): offered below 10 rows, replaced by the limit message at 10", () => {
    expect(html(9)).toContain("Add row");
    const full = html(10);
    expect(full).not.toContain("Add row");
    expect(full).toContain("Maximum 10 expenses per submission");
  });

  it("Reimbursement (20): still offered at 10 and 19 rows, replaced by the limit message at 20", () => {
    expect(html(10, 20)).toContain("Add row");
    expect(html(19, 20)).toContain("Add row");
    const full = html(20, 20);
    expect(full).not.toContain("Add row");
    expect(full).toContain("Maximum 20 expenses per submission");
  });
});

function text(buffer: Buffer): string {
  const pages: string[] = [];
  for (const match of buffer.toString("latin1").matchAll(/<<([\s\S]*?)>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    if (!match[1].includes("/FlateDecode")) continue;
    const stream = inflateSync(Buffer.from(match[2], "latin1")).toString("latin1");
    pages.push(Array.from(stream.matchAll(/\[([^\]]*)\]\s*TJ/g), (op) => Array.from(op[1].matchAll(/<([\da-f]+)>/gi), (t) => Buffer.from(t[1], "hex").toString("latin1")).join("")).join(" "));
  }
  return pages.join(" ").replace(/\s+/g, " ");
}
const long = "Local conveyance and refreshments for the Family Business Forum workshop held at the chamber";

describe("documents with 20 expenses", () => {
  it("a Cash reimbursement's voucher prints all 20 rows and the total", async () => {
    const data: CashVoucherPdfData = {
      displayNo: "CASH/MCCIA/2026-27/0107", formDate: "2026-11-24", branch: "SB Road Office", payeeName: "Priya Sharma",
      items: Array.from({ length: 20 }, (_, index) => ({ billDate: "2026-11-20", billNo: `B-${index + 1}`, description: `${long} (${index + 1})`, amount: "100.00" })),
      submittedByName: "Priya Sharma", submittedAt: "2026-11-24T05:00:00Z", recommendingAuthorityName: "Head Admin", authorityApprovedAt: null, sanctionedBy: null,
      isAdvance: false, purposeOfAdvance: null, previousPendingAdvanceAmount: null, previousPendingAdvanceSince: null,
    };
    const content = text(await renderToBuffer(<CashVoucherDocument data={data} />));
    for (const n of [1, 10, 20]) expect(content).toContain(`(${n})`);
    expect(content).toContain("2,000.00");
    expect(content).toContain("Payee's Signature");
  }, 60000);

  it("an Online reimbursement's payment advice prints all 20 expense descriptions", async () => {
    const data: PaymentAdvicePdfData = {
      displayNo: "MCCIA/2026-27/0100", formDate: "2026-11-24", branch: "SB Road Office", payeeName: "Priya Sharma", payeeAddress: "", payeeEmail: null, payeeContactPerson: null, payeeContactPhone: null,
      poNumber: null, poDate: null, deliveryChallanNo: null, deliveryChallanDate: null, billNo: "", billDate: "2026-11-24", amount: "2000.00", basicAmount: null, gstAmount: null, billPassedFor: null,
      natureOfExpenditure: Array.from({ length: 20 }, (_, index) => `Expense ${index + 1} ${long}`).join("; "), enclosures: null, specialRemarks: null, paymentMode: "NEFT",
      bankAccountNo: null, bankIfsc: null, beneficiaryName: null, bankName: null, submittedByName: "Priya Sharma", recommendingAuthorityName: "Head Admin", verifiedBy: null, verifiedAt: null, sanctionedBy: null,
      submittedAt: "2026-11-24T05:00:00Z", authorityApprovedAt: null, approvedAt: null, approvedByName: null, isAdvance: false, previousPendingAdvanceAmount: null, previousPendingAdvanceSince: null, particulars: [],
    };
    const content = text(await renderToBuffer(<PaymentAdviceDocument data={data} />));
    for (const n of [1, 10, 20]) expect(content).toContain(`Expense ${n} `);
    expect(content).toContain("2,000.00");
  }, 60000);
});
