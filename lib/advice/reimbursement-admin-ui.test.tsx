import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The Reimbursements admin tab, rendered through the real page against a fake
 * database: hidden until the switch is on, the same stage tabs as Submissions,
 * role-based default mode, and a friendly notice (not a crash) if the table is
 * missing. */
const state = vi.hoisted(() => ({
  session: null as unknown,
  rows: [] as unknown[],
  totals: [{ count: 0, sum: null as string | null }],
  tabCount: 0,
  fail: false,
  queries: [] as Array<{ fields: Record<string, unknown> | undefined }>,
}));

vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  usePathname: () => "/admin/reimbursements",
  useRouter: () => ({ push: () => undefined }),
}));
vi.mock("@/components/account/AccountMenu", () => ({ AccountMenu: () => null }));
vi.mock("@/components/account/NewSubmissionLink", () => ({ NewSubmissionLink: () => null }));
vi.mock("@/lib/admin-session", () => ({ getAdminSession: async () => state.session }));
vi.mock("@/lib/db", () => ({
  db: {
    select: (fields?: Record<string, unknown>) => {
      state.queries.push({ fields });
      const node: Record<string, unknown> = {};
      for (const method of ["from", "where", "orderBy", "limit", "offset"]) node[method] = () => node;
      node.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
        if (state.fail) return Promise.reject(new Error("relation reimbursements does not exist")).then(resolve, reject);
        const result = fields && "serialNo" in fields ? state.rows : fields && "sum" in fields ? state.totals : [{ count: state.tabCount }];
        return Promise.resolve(result).then(resolve, reject);
      };
      return node;
    },
  },
}));

import ReimbursementsPage from "../../app/admin/reimbursements/page";
import { AdminNav } from "@/components/admin/AdminNav";
import { REIMBURSEMENT_NAME, REIMBURSEMENTS_NAME } from "@/lib/reimbursement-name";

const row = (over: Record<string, unknown>) => ({
  id: "11111111-1111-4111-8111-111111111111", serialNo: "MCCIA/2026-27/0100", cashVoucherNo: null, formDate: "2026-11-20", amount: "150.50", paymentMode: "NEFT",
  submittedByName: "Priya Sharma", submittedByEmail: "priya@example.com", submittedByDepartment: "ADMIN", branch: "SB Road Office",
  status: "SUBMITTED", sentBackAt: null, editTokenExpiresAt: null, authorityApprovedAt: null, financeReceivedAt: null, verifiedAt: null, paymentDoneAt: null, totalPaid: "0", ...over,
});
const render = async (search: Record<string, string> = {}) =>
  renderToStaticMarkup(await ReimbursementsPage({ searchParams: Promise.resolve(search) }));
const SESSION = (roles: string[]) => ({ adminUserId: "u", fullName: "Admin", roles, recommendingAuthorityId: null });

describe("Reimbursements admin page", () => {
  beforeEach(() => {
    vi.stubEnv("REIMBURSEMENT_ENABLED", "true");
    state.session = SESSION(["ALL"]);
    state.rows = [];
    state.totals = [{ count: 0, sum: null }];
    state.tabCount = 0;
    state.fail = false;
    state.queries = [];
  });
  afterEach(() => vi.unstubAllEnvs());

  it("does not exist while Reimbursement is switched off (and reads nothing)", async () => {
    vi.stubEnv("REIMBURSEMENT_ENABLED", "");
    await expect(render()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(state.queries).toHaveLength(0);
  });

  it("lists each reimbursement with its number, label, mode, amount, stage and an Open link to the existing detail page", async () => {
    state.rows = [
      row({}),
      row({ id: "22222222-2222-4222-8222-222222222222", serialNo: "MCCIA/2026-27/0101", cashVoucherNo: "CASH/MCCIA/2026-27/0007", paymentMode: "CASH", amount: "75.00", status: "SUBMITTED", authorityApprovedAt: new Date("2026-11-21T05:00:00Z") }),
    ];
    state.totals = [{ count: 2, sum: "225.50" }];
    const html = await render();
    expect(html).toContain("2 matching");
    expect(html).toContain("₹ 225.50 total");
    // Online keeps the payment advice number; Cash shows the cash voucher number (same rule as Submissions).
    expect(html).toContain("MCCIA/2026-27/0100");
    expect(html).toContain("CASH/MCCIA/2026-27/0007");
    expect(html.split(`>${REIMBURSEMENT_NAME}</span>`)).toHaveLength(3);
    expect(html).toContain(`>${REIMBURSEMENTS_NAME}</h1>`);
    expect(html).toContain(">Online<");
    expect(html).toContain(">Cash<");
    expect(html).toContain('href="/admin/advice/11111111-1111-4111-8111-111111111111"');
    expect(html).toContain('href="/admin/advice/22222222-2222-4222-8222-222222222222"');
    // Stage comes from the same derivation as Submissions.
    expect(html).toContain("Waiting on Authority");
    expect(html).toContain("Awaiting Finance Review");
  });

  it("offers the Submissions stage tabs that apply (no Advance Payment), each with a count, plus All", async () => {
    state.tabCount = 3;
    const html = await render();
    for (const label of ["Waiting on Authority (3)", "Awaiting Finance Review (3)", "Received &amp; In Process (3)", "Verified - Ready for Payment (3)", "Partial Payment Done (3)", "Fully Payment Settled (3)", "Payment Done (Cash) (3)", "Sent Back (3)", "Rejected (3)"]) {
      expect(html).toContain(label);
    }
    expect(html).toContain(">All<");
    expect(html).not.toContain("Advance Payment");
  });

  it("starts on Cash for a Cash Voucher admin and on Online for a Payment Advice admin, like Submissions, and on All for everyone else", async () => {
    const selected = (html: string) => /<option value="([A-Z]*)" selected/.exec(html)?.[1] ?? "";
    state.session = SESSION(["CASH_VOUCHER"]);
    expect(selected(await render())).toBe("CASH");
    state.session = SESSION(["PAYMENT_ADVICE"]);
    expect(selected(await render())).toBe("NEFT");
    state.session = SESSION(["ALL"]);
    expect(selected(await render())).toBe("");
    // An explicit "All" choice is respected for a narrow role too.
    state.session = SESSION(["CASH_VOUCHER"]);
    expect(selected(await render({ paymentMode: "" }))).toBe("");
  });

  it("shows an empty message when nothing matches, and a notice (not a crash) when the table is not there yet", async () => {
    expect(await render()).toContain("No reimbursements match these filters.");
    state.fail = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const html = await render();
    warn.mockRestore();
    expect(html).toContain("could not be loaded");
    expect(html).toContain("migration 0034");
  });
});

describe("Finance Admin menu", () => {
  const nav = (showReimbursements?: boolean) => renderToStaticMarkup(createElement(AdminNav, {
    roleLabel: "Admin", changePasswordHref: "/admin/change-password", authorityHref: null, pendingVendorRequestCount: 0, ...(showReimbursements === undefined ? {} : { showReimbursements }),
  }));

  it("has no Reimbursements tab unless it is switched on, so the menu is exactly as before", () => {
    expect(nav()).not.toContain(REIMBURSEMENTS_NAME);
    expect(nav(false)).not.toContain(REIMBURSEMENTS_NAME);
  });

  it("wraps instead of clipping: the longer menu (and a long account name) drops the New Submission / account group to a second line on a 1366px laptop", () => {
    const html = nav(true);
    expect(html).toMatch(/<nav class="hidden flex-wrap items-center /);
    expect(html).toContain('class="ml-auto flex items-center gap-5 whitespace-nowrap border-l');
  });

  it("shows the tab right after Refunds once switched on", () => {
    const html = nav(true);
    expect(html).toContain('href="/admin/reimbursements"');
    expect(html.indexOf(">Refunds<")).toBeLessThan(html.indexOf(`>${REIMBURSEMENTS_NAME}<`));
    expect(html.indexOf(`>${REIMBURSEMENTS_NAME}<`)).toBeLessThan(html.indexOf("Vendors"));
  });
});
