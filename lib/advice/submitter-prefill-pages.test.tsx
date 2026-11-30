import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** The three new-submission pages hand the signed-in person's details to the
 * form, and the form's Recommending Authority box keeps an already-chosen
 * authority instead of clearing it on first render. */
const state = vi.hoisted(() => ({ prefill: undefined as unknown }));

vi.mock("@/lib/advice/submitter-prefill", () => ({ loadSubmitterPrefill: async () => state.prefill }));
vi.mock("@/components/public/PublicLoginMenu", () => ({ PublicLoginMenu: () => null }));
vi.mock("@/components/form/PaymentAdviceForm", () => ({
  PaymentAdviceForm: (props: Record<string, unknown>) =>
    createElement("pre", { "data-form": "" }, JSON.stringify({ mode: props.mode, prefill: props.prefill ?? null, editToken: props.editToken ?? null })),
}));
vi.mock("@/lib/db", () => ({
  db: { select: () => ({ from: () => ({ where: async () => [{ id: "auth-1", authorityName: "Head Admin" }] }) }) },
}));

import { PublicSubmissionPage } from "@/components/public/PublicSubmissionPage";
import AdvancePage from "../../app/advance/page";
import { RecommendingAuthorityField } from "@/components/form/RecommendingAuthorityField";

const PREFILL = {
  submittedByName: "Mahesh K",
  submittedByEmail: "maheshk@mcciapune.com",
  submittedByDepartment: "MEMBERSHIP",
  branch: "SB Road Office",
  recommendingAuthorityId: "auth-1",
};

/** What the (mocked) form received, read back out of the rendered page. */
function formProps(element: React.ReactElement) {
  const html = renderToStaticMarkup(element);
  const json = /<pre data-form="">(.*?)<\/pre>/.exec(html)![1].replace(/&quot;/g, '"');
  return JSON.parse(json) as { mode: string; prefill: unknown; editToken: string | null };
}

describe("new-submission pages pass the signed-in person's details to the form", () => {
  beforeEach(() => { state.prefill = PREFILL; });

  it("Payment Advice, Cash Voucher and Advance each receive the prefill, as new submissions (no edit token)", async () => {
    expect(formProps(await PublicSubmissionPage({ type: "payment-advice" }))).toEqual({ mode: "payment-advice", prefill: PREFILL, editToken: null });
    expect(formProps(await PublicSubmissionPage({ type: "cash-voucher" }))).toEqual({ mode: "cash-voucher", prefill: PREFILL, editToken: null });
    expect(formProps(await AdvancePage())).toEqual({ mode: "advance", prefill: PREFILL, editToken: null });
  });

  it("with no prefill (nobody signed in, or no lookup) the form is the same empty form as before", async () => {
    state.prefill = undefined;
    expect(formProps(await PublicSubmissionPage({ type: "payment-advice" })).prefill).toBeNull();
    expect(formProps(await AdvancePage()).prefill).toBeNull();
  });
});

describe("Recommending Authority box keeps an authority that is already chosen", () => {
  const authorities = [{ id: "auth-1", authorityName: "Head Admin" }, { id: "auth-2", authorityName: "Secretary" }];
  const render = (value: string) =>
    renderToStaticMarkup(createElement(RecommendingAuthorityField, { matchedStaff: null, allAuthorities: authorities, value, onChange: () => undefined }));

  it("shows the earlier authority's name in the box, so its own resolve step re-selects the same one instead of clearing it", () => {
    expect(render("auth-1")).toContain('value="Head Admin"');
    expect(render("auth-2")).toContain('value="Secretary"');
  });

  it("starts empty when nothing is chosen, or the chosen authority is not in the list", () => {
    expect(render("")).toContain('value=""');
    expect(render("gone")).toContain('value=""');
  });
});
