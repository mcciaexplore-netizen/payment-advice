import { inflateSync } from "node:zlib";
import { renderToBuffer } from "@react-pdf/renderer";
import { describe, expect, it } from "vitest";
import { PaymentAdviceDocument, type PaymentAdvicePdfData } from "@/lib/pdf/PaymentAdviceDocument";

/** An Online reimbursement is saved as a NEFT Payment Advice with expense
 * lines: the submitter is the payee, there is no vendor address, no Basic/GST
 * split and no bank details unless given. The existing Payment Advice PDF must
 * still render it (same shape as the NEFT Advance that has no vendor). */
function text(buffer: Buffer): string {
  const pages: string[] = [];
  for (const match of buffer.toString("latin1").matchAll(/<<([\s\S]*?)>>\s*stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    if (!match[1].includes("/FlateDecode")) continue;
    const stream = inflateSync(Buffer.from(match[2], "latin1")).toString("latin1");
    pages.push(Array.from(stream.matchAll(/\[([^\]]*)\]\s*TJ/g), (op) => Array.from(op[1].matchAll(/<([\da-f]+)>/gi), (t) => Buffer.from(t[1], "hex").toString("latin1")).join("")).join(" "));
  }
  return pages.join(" ").replace(/\s+/g, " ");
}

const online: PaymentAdvicePdfData = {
  displayNo: "MCCIA/2026-27/0100", formDate: "2026-11-24", branch: "SB Road Office",
  payeeName: "Priya Sharma", payeeAddress: "", payeeEmail: "priya@example.com", payeeContactPerson: null, payeeContactPhone: null,
  poNumber: null, poDate: null, deliveryChallanNo: null, deliveryChallanDate: null,
  billNo: "", billDate: "2026-11-24", amount: "150.50", basicAmount: null, gstAmount: null, billPassedFor: null,
  natureOfExpenditure: "Taxi to client office; Printing", enclosures: null, specialRemarks: null, paymentMode: "NEFT",
  bankAccountNo: null, bankIfsc: null, beneficiaryName: null, bankName: null,
  submittedByName: "Priya Sharma", recommendingAuthorityName: "Head Admin", verifiedBy: null, verifiedAt: null, sanctionedBy: null,
  submittedAt: "2026-11-24T05:00:00Z", authorityApprovedAt: null, approvedAt: null, approvedByName: null,
  isAdvance: false, previousPendingAdvanceAmount: null, previousPendingAdvanceSince: null, particulars: [],
};

describe("Payment Advice PDF for an Online reimbursement", () => {
  it("renders with no vendor address, Basic/GST or bank details, and shows the expense descriptions and the total", async () => {
    const buffer = await renderToBuffer(<PaymentAdviceDocument data={online} />);
    expect(buffer.subarray(0, 5).toString()).toBe("%PDF-");
    const content = text(buffer);
    expect(content).toContain("MCCIA/2026-27/0100");
    expect(content).toContain("Priya Sharma");
    expect(content).toContain("Taxi to client office; Printing");
    expect(content).toContain("150.50");
    expect(content).not.toContain("NaN");
    expect(content).not.toContain("undefined");
    expect(content).not.toContain("null");
  });
});
