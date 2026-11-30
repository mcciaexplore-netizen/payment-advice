import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/public/PublicLoginMenu", () => ({ PublicLoginMenu: () => null }));

import PaymentDeskPage from "../app/page";
import { NSW_BRANCH_LOGIN_URL } from "@/lib/external-links";
import { REIMBURSEMENT_NAME } from "@/lib/reimbursement-name";

/** Reimbursement on the Payment Desk home page: absent in production until it
 * is switched on (so the page is exactly what it was), then the last form
 * card, below the others, with its row filled. */
function renderHome(env: { node: string; reimbursement: boolean; refund: boolean }) {
  vi.stubEnv("NODE_ENV", env.node);
  vi.stubEnv("REIMBURSEMENT_ENABLED", env.reimbursement ? "true" : "");
  vi.stubEnv("REFUND_REQUESTS_ENABLED", env.refund ? "true" : "");
  return renderToStaticMarkup(createElement(PaymentDeskPage));
}
const html_ = (reimbursement: boolean) => renderHome({ node: "production", reimbursement, refund: true });
function cards(env: { node: string; reimbursement: boolean; refund: boolean }) {
  const html = renderHome(env);
  return [...html.matchAll(/<a ([^>]*)>(.*?)<\/a>/g)]
    .filter((match) => match[2].includes("<h3"))
    .map((match) => ({
      href: /href="([^"]+)"/.exec(match[1])![1],
      classes: /class="([^"]*)"/.exec(match[1])![1].split(" "),
      title: /<h3[^>]*>([^<]+)<\/h3>/.exec(match[2])![1],
      markup: match[0],
    }));
}
const NSW = "National Safety Week - Branch Login";
const spans = (card: { classes: string[] }) => card.classes.filter((name) => /^(sm|lg):col-span-/.test(name)).join(" ");

describe("Reimbursement card on the home page", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("production, switch off: no card and no link, the page is unchanged (Safety Week stays the slim full-width bar)", () => {
    const list = cards({ node: "production", reimbursement: false, refund: true });
    expect(list.map((card) => card.title)).toEqual(["Payment Advice", "Cash Payment Voucher", "Advance Payment Form", "Third Party Refund", "Cash Receipt", "Forwarding Memo", NSW]);
    expect(list.some((card) => card.href === "/reimbursement")).toBe(false);
    expect(spans(list.at(-1)!)).toBe("sm:col-span-2 lg:col-span-3");
    expect(list.at(-1)!.classes).toContain("py-3");
  });

  it("switched on: the forms keep their rows, then Reimbursement and National Safety Week sit side by side, half and half", () => {
    const list = cards({ node: "production", reimbursement: true, refund: true });
    expect(list.map((card) => card.title)).toEqual(["Payment Advice", "Cash Payment Voucher", "Advance Payment Form", "Third Party Refund", "Cash Receipt", "Forwarding Memo", REIMBURSEMENT_NAME, NSW]);
    const reimbursement = list.find((card) => card.title === REIMBURSEMENT_NAME)!;
    expect(reimbursement.href).toBe("/reimbursement");
    expect(reimbursement.markup).toContain("bg-fuchsia-600");
    expect(reimbursement.markup).toContain("For expense reimbursements paid to the submitter, in cash or online.");
    expect(reimbursement.markup).toContain("Open form →");
    // Neither stretches: both are single boxes in a two-column row.
    expect(spans(reimbursement)).toBe("");
    const safety = list.at(-1)!;
    expect(spans(safety)).toBe("");
    expect(safety.href).toBe(NSW_BRANCH_LOGIN_URL);
    expect(safety.markup).not.toContain("target=");
    expect(safety.markup).toContain("bg-rose-600");
    expect(safety.markup).toContain("Open portal →");
    // The six forms keep their own grid, and the half-and-half row is its own two-column grid after it.
    const html = html_(true);
    const rowAt = html.indexOf('class="grid grid-cols-1 gap-4 sm:grid-cols-2"');
    expect(rowAt).toBeGreaterThan(html.indexOf('class="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"'));
    expect(html.indexOf(REIMBURSEMENT_NAME, rowAt)).toBeGreaterThan(rowAt);
    expect(html.indexOf("National Safety Week", rowAt)).toBeGreaterThan(html.indexOf(REIMBURSEMENT_NAME, rowAt));
    // The last form card keeps the span it always had.
    expect(list.slice(0, 6).map(spans)).toEqual(["", "", "", "", "", "sm:col-span-1 lg:col-span-1"]);
  });

  it("switched on without Refund: the five forms fill their rows as before, then the same half-and-half row", () => {
    const list = cards({ node: "production", reimbursement: true, refund: false });
    expect(list.map((card) => card.title)).toEqual(["Payment Advice", "Cash Payment Voucher", "Advance Payment Form", "Forwarding Memo", "Cash Receipt", REIMBURSEMENT_NAME, NSW]);
    expect(spans(list.find((card) => card.title === "Cash Receipt")!)).toBe("sm:col-span-2 lg:col-span-2");
    expect(spans(list.find((card) => card.title === REIMBURSEMENT_NAME)!)).toBe("");
  });

  it("development: always shown, as a preview", () => {
    expect(cards({ node: "development", reimbursement: false, refund: true }).some((card) => card.title === REIMBURSEMENT_NAME)).toBe(true);
  });
});
