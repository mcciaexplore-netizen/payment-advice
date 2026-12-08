import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

/** The Staff Reimbursement form has a Documents section with optional Other
 * Documents, like the other modules, and nothing else is added to it. */
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined }) }));

import { PaymentAdviceForm } from "@/components/form/PaymentAdviceForm";
import type { PaymentAdviceFormInput } from "@/lib/validation/payment-advice";

type Mode = "reimbursement" | "cash-voucher" | "payment-advice" | "advance";
const render = (mode: Mode, prefill?: Partial<PaymentAdviceFormInput>, existingAttachments?: Record<string, string[]>) =>
  renderToStaticMarkup(createElement(PaymentAdviceForm, { mode, recommendingAuthorities: [], prefill, existingAttachments }));

describe("Staff Reimbursement documents", () => {
  it("Cash: shows '4. Documents' with an Other Documents slot (several files, up to 3)", () => {
    const html = render("reimbursement");
    expect(html).toContain("4. Documents");
    expect(html).toContain("Other Documents");
    expect(html).toContain("multiple");
    expect(html).toContain("MB of new attachments added");
  });

  it("Online: the section follows the Bank details and Enclosures sections, so it is '5. Documents'", () => {
    const html = render("reimbursement", { paymentMode: "NEFT" });
    expect(html).toContain("5. Documents");
    expect(html).toContain("Other Documents");
    expect(html).not.toContain("4. Documents");
  });

  it("offers no Tax Invoice, Approval / Budget Letter, Purchase Order or Delivery Challan slot", () => {
    for (const paymentMode of ["CASH", "NEFT"] as const) {
      const html = render("reimbursement", { paymentMode });
      for (const label of ["Tax Invoice", "Approval / Budget Letter", "Purchase Order", "Delivery Challan"]) {
        expect(html, `${paymentMode} ${label}`).not.toContain(label);
      }
    }
  });

  it("when a sent-back reimbursement is corrected, the Other Documents already on file are shown", () => {
    const html = render("reimbursement", undefined, { OTHER: ["earlier-supporting-note.pdf"] });
    expect(html).toContain("earlier-supporting-note.pdf");
  });

  it("the other forms keep their Documents sections exactly as before", () => {
    const cash = render("cash-voucher");
    expect(cash).toContain("4. Documents");
    expect(cash).toContain("Approval / Budget Letter");
    expect(cash).toContain("Other Documents");
    const advice = render("payment-advice");
    expect(advice).toContain("6. Documents");
    expect(advice).toContain("Tax Invoice");
    expect(advice).toContain("Other Documents");
    expect(render("advance")).toContain("Purchase Order");
  });
});
