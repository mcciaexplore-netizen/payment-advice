import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Who can see Settings > Users: the switch, the developer list, the Payment
 * Desk menu item, the page, and the sign-in gate in front of the page and its
 * API. */
type Session = import("@/lib/auth").AdminSessionPayload;
const state = vi.hoisted(() => ({
  session: null as null | import("@/lib/auth").AdminSessionPayload,
  /** What the database holds for the signed-in account (null: no such account). */
  account: null as null | { email: string; isActive: boolean },
  lookups: 0,
}));
vi.mock("@/lib/admin-session", () => ({ getAdminSession: async () => state.session }));
vi.mock("@/lib/db", () => ({
  db: { select: () => ({ from: () => ({ where: () => ({ limit: async () => { state.lookups += 1; return state.account ? [state.account] : []; } }) }) }) },
}));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
vi.mock("@/components/admin/UsersManager", () => ({ UsersManager: () => null }));

import { createAdminSessionToken } from "@/lib/auth";
import { proxy } from "../../proxy";
import { GET as sessionRoute } from "../../app/api/session/route";
import UsersSettingsPage from "../../app/admin/settings/users/page";
import { canManageUsers, isSettingsDeveloper } from "./access";
import { developerEmails, userManagementEnabled, userManagementVisible } from "./config";

const as = (roles: string[]): Session => ({ adminUserId: "u1", fullName: "Someone", roles: roles as Session["roles"], recommendingAuthorityId: null });
const DEVELOPER = "dev.person@example.com";

/** Production, screen on, one developer listed, and that developer signed in. */
function asDeveloper(roles: string[] = ["ALL", "SELF"]) {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("USER_MANAGEMENT_ENABLED", "true");
  vi.stubEnv("USER_MANAGEMENT_DEVELOPER_EMAILS", DEVELOPER);
  state.session = as(roles);
  state.account = { email: DEVELOPER, isActive: true };
}

beforeEach(() => { state.lookups = 0; state.account = null; });
afterEach(() => vi.unstubAllEnvs());

describe("the switch", () => {
  it("is on only when USER_MANAGEMENT_ENABLED is exactly 'true'", () => {
    for (const value of ["", "1", "TRUE", "yes", "false"]) { vi.stubEnv("USER_MANAGEMENT_ENABLED", value); expect(userManagementEnabled()).toBe(false); }
    vi.stubEnv("USER_MANAGEMENT_ENABLED", "true");
    expect(userManagementEnabled()).toBe(true);
  });

  it("exists in production only with the switch on, and always (as a preview) in development", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("USER_MANAGEMENT_ENABLED", "");
    expect(userManagementVisible()).toBe(false);
    vi.stubEnv("USER_MANAGEMENT_ENABLED", "true");
    expect(userManagementVisible()).toBe(true);
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("USER_MANAGEMENT_ENABLED", "");
    expect(userManagementVisible()).toBe(true);
  });
});

describe("the developer list", () => {
  it("reads comma separated emails in any letter case, ignoring spaces and blanks", () => {
    vi.stubEnv("USER_MANAGEMENT_DEVELOPER_EMAILS", " Dev.Person@Example.com , second@example.com,, ");
    expect(developerEmails()).toEqual(["dev.person@example.com", "second@example.com"]);
  });

  it("is empty (nobody) when unset or blank", () => {
    vi.stubEnv("USER_MANAGEMENT_DEVELOPER_EMAILS", "");
    expect(developerEmails()).toEqual([]);
    vi.stubEnv("USER_MANAGEMENT_DEVELOPER_EMAILS", " , ");
    expect(developerEmails()).toEqual([]);
  });
});

describe("who is a developer", () => {
  it("an all-access account whose email is listed and switched on", async () => {
    asDeveloper();
    expect(await isSettingsDeveloper(state.session)).toBe(true);
    vi.stubEnv("USER_MANAGEMENT_DEVELOPER_EMAILS", "other@example.com, Dev.Person@EXAMPLE.com");
    expect(await isSettingsDeveloper(state.session)).toBe(true);
  });

  it("not another all-access administrator whose email is not listed", async () => {
    asDeveloper();
    state.account = { email: "owner@example.com", isActive: true };
    expect(await isSettingsDeveloper(state.session)).toBe(false);
  });

  it("not the developer's account without the ALL role, however it is listed", async () => {
    asDeveloper();
    for (const role of ["PAYMENT_ADVICE", "CASH_VOUCHER", "AUTHORITY", "BRANCH", "DEPARTMENT", "SELF", "CASH_RECEIPT"]) {
      expect(await isSettingsDeveloper(as([role])), role).toBe(false);
    }
    expect(state.lookups).toBe(0); // no point asking the database
  });

  it("nobody at all when the list is empty (the database is not even asked)", async () => {
    asDeveloper();
    vi.stubEnv("USER_MANAGEMENT_DEVELOPER_EMAILS", "");
    expect(await isSettingsDeveloper(state.session)).toBe(false);
    expect(state.lookups).toBe(0);
  });

  it("not once the login is switched off or deleted, even with a valid cookie", async () => {
    asDeveloper();
    state.account = { email: DEVELOPER, isActive: false };
    expect(await isSettingsDeveloper(state.session)).toBe(false);
    state.account = null;
    expect(await isSettingsDeveloper(state.session)).toBe(false);
  });

  it("not signed out", async () => {
    asDeveloper();
    expect(await isSettingsDeveloper(null)).toBe(false);
    expect(await isSettingsDeveloper(undefined)).toBe(false);
  });
});

describe("who may manage logins", () => {
  it("a developer, while the screen exists", async () => {
    asDeveloper();
    expect(await canManageUsers(state.session)).toBe(true);
  });

  it("nobody in production while the switch is off, not even a developer", async () => {
    asDeveloper();
    vi.stubEnv("USER_MANAGEMENT_ENABLED", "");
    expect(await canManageUsers(state.session)).toBe(false);
  });

  it("a developer in development (as a preview), but still no one else", async () => {
    asDeveloper();
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("USER_MANAGEMENT_ENABLED", "");
    expect(await canManageUsers(state.session)).toBe(true);
    state.account = { email: "owner@example.com", isActive: true };
    expect(await canManageUsers(state.session)).toBe(false);
  });
});

describe("Settings in the Payment Desk menu (/api/session)", () => {
  it("is offered to the developer, pointing at the Users screen", async () => {
    asDeveloper();
    const body = await (await sessionRoute()).json();
    expect(body.settings).toEqual({ href: "/admin/settings/users", title: "Settings", description: "Add, edit and delete user logins" });
    expect(body.dashboards.length).toBeGreaterThan(0);
  });

  it("is not offered to anyone else, even another all-access administrator", async () => {
    asDeveloper();
    state.account = { email: "owner@example.com", isActive: true };
    expect(await (await sessionRoute()).json()).not.toHaveProperty("settings");
    for (const roles of [["SELF"], ["AUTHORITY"], ["PAYMENT_ADVICE"], ["CASH_VOUCHER"], ["BRANCH"]]) {
      state.session = as(roles);
      state.account = { email: DEVELOPER, isActive: true };
      expect(await (await sessionRoute()).json(), roles.join()).not.toHaveProperty("settings");
    }
  });

  it("is not offered while the screen is off in production", async () => {
    asDeveloper();
    vi.stubEnv("USER_MANAGEMENT_ENABLED", "");
    expect(await (await sessionRoute()).json()).not.toHaveProperty("settings");
  });

  it("is absent when signed out", async () => {
    state.session = null;
    expect(await (await sessionRoute()).json()).toEqual({ signedIn: false });
  });
});

describe("the Users page", () => {
  it("opens for the developer and is 'not found' for everyone else, signed in or not", async () => {
    asDeveloper();
    expect(await UsersSettingsPage()).toBeTruthy();
    // Another all-access administrator.
    state.account = { email: "owner@example.com", isActive: true };
    await expect(UsersSettingsPage()).rejects.toThrow("NEXT_NOT_FOUND");
    // Staff and narrower roles.
    state.account = { email: DEVELOPER, isActive: true };
    for (const roles of [["SELF"], ["PAYMENT_ADVICE"], ["AUTHORITY"]]) { state.session = as(roles); await expect(UsersSettingsPage()).rejects.toThrow("NEXT_NOT_FOUND"); }
    state.session = null;
    await expect(UsersSettingsPage()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("is 'not found' for the developer too while the switch is off in production", async () => {
    asDeveloper();
    vi.stubEnv("USER_MANAGEMENT_ENABLED", "");
    await expect(UsersSettingsPage()).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("the sign-in gate in front of Settings > Users and its API", () => {
  // (Other tests here unstub the environment after each run, so this is set per test.)
  beforeEach(() => { vi.stubEnv("AUTH_SECRET", "test-secret-at-least-this-long-for-hs256"); });
  async function visit(path: string, roles: string[] | null) {
    const headers: Record<string, string> = {};
    if (roles) headers.cookie = `mccia_admin_session=${await createAdminSessionToken({ adminUserId: "u1", fullName: "User", roles: roles as never, recommendingAuthorityId: null })}`;
    return proxy(new NextRequest(`http://localhost${path}`, { headers }));
  }
  const location = (response: Response) => response.headers.get("location");

  it("signed out or without a Finance role: the page goes to the Finance login and the API says 401", async () => {
    for (const roles of [null, ["SELF"], ["AUTHORITY"], ["BRANCH"]]) {
      expect(location(await visit("/admin/settings/users", roles)), String(roles)).toBe("http://localhost/admin/login");
      const api = await visit("/api/admin/users", roles);
      expect(api.status, String(roles)).toBe(401);
    }
  });

  it("with a Finance role the gate lets the request through (the route itself then still requires a developer account)", async () => {
    for (const roles of [["ALL"], ["PAYMENT_ADVICE"], ["CASH_VOUCHER"]]) {
      expect(location(await visit("/admin/settings/users", roles))).toBeNull();
      expect((await visit("/api/admin/users", roles)).status).toBe(200);
    }
  });
});
