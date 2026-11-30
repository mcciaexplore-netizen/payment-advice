import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), "utf8");

describe("Payment Desk dedicated public pages", () => {
  it("routes the landing choices and the two confirmed follow-up links correctly", () => {
    expect(read("app/page.tsx")).toContain('{ href: "/payment-advice", title: "Payment Advice"');
    expect(read("app/page.tsx")).toContain('href: "/cash-voucher", title: "Cash Payment Voucher"');
    expect(read("app/page.tsx")).toContain('href: "/advance", title: "Advance Payment Form"');
    expect(read("app/advance/page.tsx")).toContain('href="/payment-advice"');
    expect(read("app/submitted/[serial]/page.tsx")).toContain('href="/payment-advice"');
  });

  it("uses fixed page modes and keeps the mode chooser only for Advance", () => {
    const form = read("components/form/PaymentAdviceForm.tsx");
    expect(read("app/payment-advice/page.tsx")).toContain('type="payment-advice"');
    expect(read("app/cash-voucher/page.tsx")).toContain('type="cash-voucher"');
    expect(form).toContain('paymentMode: isCashVoucher ? "CASH" : "NEFT"');
    expect(form).toContain('{isAdvance ? <Field label="Mode"');
    expect(form).toContain('isCashVoucher ? "2. Bill & reference"');
    expect(form).toContain('isCashVoucher ? "3. Enclosures & remarks"');
    expect(form).toContain('isCashVoucher ? "4. Documents"');
    expect(form).toContain('label="Other Documents"');
    expect(form).toContain("!isAdvance && !isCashVoucher");
  });

  it("renders Branch and Department controls once in the shared form used by all three routes", () => {
    const form = read("components/form/PaymentAdviceForm.tsx");
    expect(form.match(/label="Your Branch"/g)).toHaveLength(1);
    expect(form.match(/label="Your Department"/g)).toHaveLength(1);
    expect(form).toContain('submittedByDepartmentOption === "OTHERS"');
    for (const branch of ["SB Road Office", "Tilak Road Office", "Hadapsar Office", "Bhosari Office", "Ahilyanagar Office"]) {
      expect(read("lib/validation/payment-advice.ts")).toContain(`"${branch}"`);
    }
  });

  it("keeps Form Date read-only and server-controlled as today's IST date", () => {
    const form = read("components/form/PaymentAdviceForm.tsx");
    const submitRoute = read("app/api/submit/route.ts");
    const editRoute = read("app/api/edit/[token]/route.ts");
    expect(form).toContain('<input type="hidden" {...register("formDate")} />');
    expect(form).toContain('value={today} readOnly aria-readonly="true"');
    expect(form).toContain('help="Automatically set to today."');
    expect(form).not.toContain("change if backdating");
    expect(submitRoute).toContain("const formDate = todayInIst(now)");
    expect(editRoute).toContain("const formDate = todayInIst(now)");
    expect(submitRoute).not.toContain("formDate: values.formDate");
    expect(editRoute).not.toContain("formDate: values.formDate");
  });

  it("seeds one blank Cash row and appends one blank row per click", () => {
    const form = read("components/form/PaymentAdviceForm.tsx");
    const cashItems = read("components/form/CashVoucherItemsField.tsx");
    expect(form).toContain("clientKey: crypto.randomUUID()");
    expect(cashItems).toContain("if (fields.length >= maxExpenses) return");
    expect(cashItems).toContain("append({");
    expect(cashItems.match(/append\(\{/g)).toHaveLength(1);
    // Cash Voucher keeps 10 rows; Reimbursement passes 20 (see reimbursement tests).
    expect(cashItems).toContain("const DEFAULT_MAX_EXPENSES = 10");
    expect(cashItems).toContain("expenses per submission");
    expect(cashItems).not.toContain('amount: 0');
    expect(read("components/form/LineItemsField.tsx")).toContain('append({ description: "", amount: undefined as unknown as number })');
  });

  it("surfaces invalid fields and missing Cash bills at the top after submit is clicked", () => {
    const form = read("components/form/PaymentAdviceForm.tsx");
    expect(form).toContain("handleSubmit(onSubmit, onInvalid)");
    expect(form).toContain("Please complete the highlighted required fields, then submit again.");
    expect(form).toContain("setSubmitError(message)");
  });
});
