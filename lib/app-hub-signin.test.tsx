import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined, refresh: () => undefined }) }));

import { newTabSignInHref, requestEmbeddedStorageAccess, sessionWasKept } from "@/lib/app-hub-signin";
import { DashboardLoginForm } from "@/components/account/DashboardLoginForm";

describe("asking for the sign-in cookie inside the App Hub", () => {
  it("a browser that already allows it (Chrome by default) is never prompted", async () => {
    const requestStorageAccess = vi.fn(async () => undefined);
    expect(await requestEmbeddedStorageAccess({ hasStorageAccess: async () => true, requestStorageAccess })).toBe("granted");
    expect(requestStorageAccess).not.toHaveBeenCalled();
  });

  it("Safari without access is asked once, and a yes is granted", async () => {
    const requestStorageAccess = vi.fn(async () => undefined);
    expect(await requestEmbeddedStorageAccess({ hasStorageAccess: async () => false, requestStorageAccess })).toBe("granted");
    expect(requestStorageAccess).toHaveBeenCalledTimes(1);
  });

  it("a refusal (or any error) is 'denied' and never throws, so the sign-in still goes ahead", async () => {
    expect(await requestEmbeddedStorageAccess({ hasStorageAccess: async () => false, requestStorageAccess: async () => { throw new Error("NotAllowedError"); } })).toBe("denied");
    expect(await requestEmbeddedStorageAccess({ hasStorageAccess: async () => { throw new Error("x"); }, requestStorageAccess: async () => undefined })).toBe("denied");
  });

  it("a browser without the API is 'unsupported'", async () => {
    expect(await requestEmbeddedStorageAccess({})).toBe("unsupported");
  });
});

describe("checking that the session stuck", () => {
  const reply = (body: unknown, ok = true) => async () => ({ ok, json: async () => body }) as Response;
  it("signed in: kept; signed out: not kept (the Safari loop)", async () => {
    expect(await sessionWasKept(reply({ signedIn: true, fullName: "A" }))).toBe(true);
    expect(await sessionWasKept(reply({ signedIn: false }))).toBe(false);
  });
  it("a server or network error never shows the 'blocked' message", async () => {
    expect(await sessionWasKept(reply({}, false))).toBe(true);
    expect(await sessionWasKept(async () => { throw new Error("offline"); })).toBe(true);
  });
});

describe("the new tab button", () => {
  it("goes to the normal (not embedded) sign-in page, then on to where the person was heading", () => {
    expect(newTabSignInHref("/")).toBe("/login");
    expect(newTabSignInHref("/payment-advice")).toBe("/login?next=%2Fpayment-advice");
  });
});

describe("the sign-in form", () => {
  const form = fs.readFileSync(path.join(process.cwd(), "components/account/DashboardLoginForm.tsx"), "utf8");

  it("only inside the App Hub: asks for access from the Sign in click, before signing in, then checks the session", () => {
    const submitBody = form.slice(form.indexOf("async function submit"), form.indexOf("return (\n"));
    expect(submitBody).toContain("if (embedded) await requestEmbeddedStorageAccess(document);");
    expect(submitBody.indexOf("requestEmbeddedStorageAccess")).toBeLessThan(submitBody.indexOf("await fetch(endpoint"));
    expect(submitBody).toContain('if (embedded && !(await sessionWasKept(() => fetch("/api/session", { cache: "no-store" })))) {');
  });

  it("renders exactly as before outside the App Hub, with no blocked message", () => {
    const html = renderToStaticMarkup(<DashboardLoginForm title="Payment Desk" description="Sign in" endpoint="/api/login" fieldPrefix="desk" redirectTo="/" />);
    expect(html).toContain(">Sign in</button>");
    expect(html).not.toContain("did not keep the sign-in");
    expect(html).not.toContain('class="flex w-full flex-col gap-4 hidden"');
  });

  it("no em dashes in the new wording", () => {
    const added = form.slice(form.indexOf("{cookieBlocked ? ("), form.indexOf("<form onSubmit"));
    expect(added).not.toContain("—");
    expect(fs.readFileSync(path.join(process.cwd(), "lib/app-hub-signin.ts"), "utf8")).not.toContain("—");
  });
});
