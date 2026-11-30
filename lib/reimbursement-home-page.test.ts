import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/public/PublicLoginMenu", () => ({ PublicLoginMenu: () => null }));

import PaymentDeskPage from "../app/page";

/** Reimbursement on the Payment Desk home page: absent in production until it
 * is switched on (so the page is exactly what it was), then the last form
 * card, below the others, with its row filled. */
function cards(env: { node: string; reimbursement: boolean; refund: boolean }) {
  vi.stubEnv("NODE_ENV", env.node);
  vi.stubEnv("REIMBURSEMENT_ENABLED", env.reimbursement ? "true" : "");
  vi.stubEnv("REFUND_REQUESTS_ENABLED", env.refund ? "true" : "");
  const html = renderToStaticMarkup(createElement(PaymentDeskPage));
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

  it("production, switch off: no card and no link, the page is unchanged", () => {
    const list = cards({ node: "production", reimbursement: false, refund: true });
    expect(list.map((card) => card.title)).toEqual(["Payment Advice", "Cash Payment Voucher", "Advance Payment Form", "Third Party Refund", "Cash Receipt", "Forwarding Memo", NSW]);
    expect(list.some((card) => card.href === "/reimbursement")).toBe(false);
  });

  it("switched on with Refund: the seventh card, below the others, spanning the whole last row", () => {
    const list = cards({ node: "production", reimbursement: true, refund: true });
    expect(list.map((card) => card.title)).toEqual(["Payment Advice", "Cash Payment Voucher", "Advance Payment Form", "Third Party Refund", "Cash Receipt", "Forwarding Memo", "Reimbursement", NSW]);
    const reimbursement = list.find((card) => card.title === "Reimbursement")!;
    expect(reimbursement.href).toBe("/reimbursement");
    expect(reimbursement.markup).toContain("bg-fuchsia-600");
    expect(reimbursement.markup).toContain("For expense reimbursements paid to the submitter, in cash or online.");
    expect(spans(reimbursement)).toBe("sm:col-span-2 lg:col-span-3");
    // Every other form card keeps its own place and width.
    expect(list.slice(0, 6).map(spans)).toEqual(["", "", "", "", "", ""]);
  });

  it("switched on without Refund: six cards make two full rows of three, so Reimbursement needs no stretching", () => {
    const list = cards({ node: "production", reimbursement: true, refund: false });
    expect(list.map((card) => card.title)).toEqual(["Payment Advice", "Cash Payment Voucher", "Advance Payment Form", "Forwarding Memo", "Cash Receipt", "Reimbursement", NSW]);
    expect(spans(list.find((card) => card.title === "Reimbursement")!)).toBe("sm:col-span-1 lg:col-span-1");
  });

  it("development: always shown, as a preview", () => {
    expect(cards({ node: "development", reimbursement: false, refund: true }).some((card) => card.title === "Reimbursement")).toBe(true);
  });
});
