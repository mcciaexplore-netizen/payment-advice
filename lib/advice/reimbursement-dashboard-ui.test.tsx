import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The Reimbursements section of the Finance dashboard: absent until switched
 * on, the same stage cards as the Pipeline Summary (no Advance card), the
 * latest rows, scoped like the rest of the dashboard, and never able to break
 * the page if the table is missing. */
const state = vi.hoisted(() => ({
  rows: [] as unknown[],
  cardCount: 0,
  fail: false,
  queries: [] as Array<{ fields: Record<string, unknown> | undefined; limit?: number }>,
}));

vi.mock("@/lib/db", () => ({
  db: {
    select: (fields?: Record<string, unknown>) => {
      const query: { fields: Record<string, unknown> | undefined; limit?: number } = { fields };
      state.queries.push(query);
      const node: Record<string, unknown> = {};
      for (const method of ["from", "where", "orderBy"]) node[method] = () => node;
      node.limit = (value: number) => { query.limit = value; return node; };
      node.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
        if (state.fail) return Promise.reject(new Error("relation reimbursements does not exist")).then(resolve, reject);
        return Promise.resolve(fields && "serialNo" in fields ? state.rows : [{ count: state.cardCount, sum: String(state.cardCount * 100) }]).then(resolve, reject);
      };
      return node;
    },
  },
}));

import { ReimbursementsDashboardSection, ReimbursementsDashboardView } from "@/components/admin/ReimbursementsDashboardSection";
import { PipelineSummary } from "@/components/admin/PipelineSummary";
import { REIMBURSEMENTS_NAME } from "@/lib/reimbursement-name";

const row = (over: Record<string, unknown>) => ({
  id: "11111111-1111-4111-8111-111111111111", serialNo: "MCCIA/2026-27/0100", cashVoucherNo: null, formDate: "2026-11-20", amount: "150.50", paymentMode: "NEFT",
  submittedByName: "Priya Sharma", submittedByEmail: "priya@example.com", submittedByDepartment: "ADMIN", branch: "SB Road Office",
  status: "SUBMITTED", sentBackAt: null, editTokenExpiresAt: null, authorityApprovedAt: null, financeReceivedAt: null, verifiedAt: null, paymentDoneAt: null, totalPaid: "0", ...over,
});
const section = async (roleMode?: "CASH" | "NEFT") => {
  const element = await ReimbursementsDashboardSection({ roleMode });
  return element ? renderToStaticMarkup(element) : "";
};

describe("Reimbursements section on the Finance dashboard", () => {
  beforeEach(() => { vi.stubEnv("REIMBURSEMENT_ENABLED", "true"); state.rows = []; state.cardCount = 0; state.fail = false; state.queries = []; });
  afterEach(() => vi.unstubAllEnvs());

  it("is absent, and reads nothing, while Reimbursement is switched off", async () => {
    vi.stubEnv("REIMBURSEMENT_ENABLED", "");
    expect(await section()).toBe("");
    expect(state.queries).toHaveLength(0);
  });

  it("shows a card per stage that applies (nine, no Advance Payment), each linking to that stage in the Reimbursements tab", async () => {
    state.cardCount = 2;
    state.rows = [row({})];
    const html = await section();
    expect(html).toContain(`>${REIMBURSEMENTS_NAME}<`);
    expect(html).toContain('href="/admin/reimbursements">View all');
    for (const label of ["Waiting on Authority", "Awaiting Finance Review", "Received &amp; In Process", "Verified - Ready for Payment", "Partial Payment Done", "Fully Payment Settled", "Payment Done (Cash)", "Sent Back", "Rejected"]) expect(html).toContain(label);
    expect(html).not.toContain("Advance Payment");
    expect(html).toContain('href="/admin/reimbursements?tab=waiting_authority"');
    expect(html).toContain('href="/admin/reimbursements?tab=rejected"');
    expect(html).not.toContain("Pipeline Summary");
  });

  it("lists the latest 5 reimbursements with an Open link to the existing detail page", async () => {
    state.cardCount = 1;
    state.rows = [row({})];
    const html = await section();
    expect(html).toContain("Latest 1");
    expect(html).toContain("MCCIA/2026-27/0100");
    expect(html).toContain('href="/admin/advice/11111111-1111-4111-8111-111111111111"');
    expect(state.queries.find((query) => query.fields && "serialNo" in query.fields)?.limit).toBe(5);
  });

  it("says so when there are none yet, instead of an empty table", async () => {
    const html = await section();
    expect(html).toContain("No reimbursements yet.");
    expect(html).not.toContain("<table");
  });

  it("follows the dashboard's role scope: a Cash admin's links open the tab on Cash", async () => {
    state.cardCount = 1;
    state.rows = [row({})];
    const html = await section("CASH");
    expect(html).toContain('href="/admin/reimbursements?paymentMode=CASH">View all');
    expect(html).toContain('href="/admin/reimbursements?tab=sent_back&amp;paymentMode=CASH"');
  });

  it("is left out (not an error) when the reimbursements table is not there yet", async () => {
    state.fail = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await section()).toBe("");
    warn.mockRestore();
  });
});

describe("Pipeline Summary heading", () => {
  const metrics = [{ tab: "waiting_authority", count: 1, sum: 10 }];
  it("is unchanged by default, and can be omitted by a caller that supplies its own", () => {
    expect(renderToStaticMarkup(createElement(PipelineSummary, { metrics }))).toContain("Pipeline Summary");
    expect(renderToStaticMarkup(createElement(PipelineSummary, { metrics, title: null }))).not.toContain("<h2");
    expect(renderToStaticMarkup(createElement(ReimbursementsDashboardView, { metrics: [], rows: [] }))).toContain("No reimbursements yet.");
  });
});
