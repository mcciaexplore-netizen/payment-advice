import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** The Users routes end to end (route handler, access check, rules, store),
 * with the real database replaced: who may use them, what they return, the
 * audit trail, and the preview that must never touch real accounts. */
const state = vi.hoisted(() => ({
  session: null as null | { adminUserId: string; fullName: string; roles: string[] },
  audit: [] as Array<Record<string, unknown>>,
  dbCalls: 0,
  /** What the database holds for the signed-in account (the developer check reads it). */
  account: null as null | { email: string; isActive: boolean },
}));

vi.mock("@/lib/admin-session", () => ({ getAdminSession: async () => state.session }));
vi.mock("@/lib/db", () => ({
  db: {
    insert: () => ({ values: async (row: Record<string, unknown>) => { state.dbCalls += 1; state.audit.push(row); } }),
    select: () => ({ from: () => ({ where: () => ({ limit: async () => (state.account ? [state.account] : []) }) }) }),
  },
}));
// The "live" store is stood in for by a marked in-memory one: this test is about routing, access and logging.
vi.mock("./db-store", async () => {
  const { MemoryUserStore } = await vi.importActual<typeof import("./store")>("./store");
  class LiveStandIn extends MemoryUserStore { readonly live = true; }
  return { DbUserStore: LiveStandIn };
});
vi.mock("@/lib/admin-users", () => ({ hashPassword: async (password: string) => `hashed:${password}` }));

import { GET as listUsers, POST as createUser } from "../../app/api/admin/users/route";
import { PATCH as patchUser, DELETE as deleteUser } from "../../app/api/admin/users/[id]/route";
import { POST as resetPassword } from "../../app/api/admin/users/[id]/password/route";

const ADMIN_SESSION = { adminUserId: "b0000000-0000-4000-8000-000000000777", fullName: "AI Studio", roles: ["ALL", "SELF"] };
const DEVELOPER = "dev.person@example.com";
const PRIYA = "b0000000-0000-4000-8000-000000000002";
const SANA = "b0000000-0000-4000-8000-000000000004";
const request = (method: string, body?: unknown) => new NextRequest("http://localhost/api/admin/users", { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

describe("Users routes", () => {
  beforeEach(() => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("USER_MANAGEMENT_ENABLED", "true");
    vi.stubEnv("USER_MANAGEMENT_DEVELOPER_EMAILS", DEVELOPER);
    state.session = ADMIN_SESSION;
    state.account = { email: DEVELOPER, isActive: true };
    state.audit = [];
    state.dbCalls = 0;
  });
  afterEach(() => vi.unstubAllEnvs());

  describe("who may use them", () => {
    it("signed out: 401, and nothing is read", async () => {
      state.session = null;
      expect((await listUsers()).status).toBe(401);
      expect((await createUser(request("POST", {}))).status).toBe(401);
      expect((await deleteUser(request("DELETE"), ctx(PRIYA))).status).toBe(401);
    });

    it("anyone who is not a developer account (staff, authority, a narrow Finance role): 404, the screen does not exist for them", async () => {
      for (const roles of [["SELF"], ["AUTHORITY"], ["PAYMENT_ADVICE"], ["CASH_VOUCHER"], ["BRANCH"], ["DEPARTMENT"], ["CASH_RECEIPT"]]) {
        state.session = { ...ADMIN_SESSION, roles };
        expect((await listUsers()).status, roles.join()).toBe(404);
        expect((await patchUser(request("PATCH", { isActive: false }), ctx(PRIYA))).status, roles.join()).toBe(404);
        expect((await resetPassword(request("POST", { password: "abcdefgh1" }), ctx(PRIYA))).status, roles.join()).toBe(404);
      }
    });

    it("another all-access administrator who is not on the developer list: 404 for every action", async () => {
      state.account = { email: "owner@example.com", isActive: true };
      expect((await listUsers()).status).toBe(404);
      expect((await createUser(request("POST", { fullName: "X Y", email: "xy@example.com", password: "abcdefgh1", grants: [{ role: "SELF" }] }))).status).toBe(404);
      expect((await patchUser(request("PATCH", { isActive: false }), ctx(PRIYA))).status).toBe(404);
      expect((await resetPassword(request("POST", { password: "abcdefgh1" }), ctx(PRIYA))).status).toBe(404);
      expect((await deleteUser(request("DELETE"), ctx(PRIYA))).status).toBe(404);
      expect(state.audit).toHaveLength(0);
    });

    it("nobody is let in when the developer list is empty", async () => {
      vi.stubEnv("USER_MANAGEMENT_DEVELOPER_EMAILS", "");
      expect((await listUsers()).status).toBe(404);
    });

    it("the developer's login switched off or deleted: 404 at once, even with a valid cookie", async () => {
      state.account = { email: DEVELOPER, isActive: false };
      expect((await listUsers()).status).toBe(404);
      state.account = null;
      expect((await listUsers()).status).toBe(404);
    });

    it("production with the switch off: the screen does not exist (404), even for the developer", async () => {
      vi.stubEnv("USER_MANAGEMENT_ENABLED", "");
      expect((await listUsers()).status).toBe(404);
      expect((await createUser(request("POST", {}))).status).toBe(404);
      expect((await deleteUser(request("DELETE"), ctx(PRIYA))).status).toBe(404);
    });

    it("never caches what it returns", async () => {
      expect((await listUsers()).headers.get("cache-control")).toBe("private, no-store");
    });
  });

  describe("the list", () => {
    it("returns the people and the choices the forms offer, with no password or hash anywhere", async () => {
      const response = await listUsers();
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body).toMatchObject({ mode: "live", currentUserId: ADMIN_SESSION.adminUserId });
      expect(body.users.length).toBeGreaterThan(0);
      expect(body.authorities.length).toBeGreaterThan(0);
      expect(body.branches).toContain("SB Road Office");
      expect(body.departments).toContain("CBP");
      expect(body.departments).not.toContain("OTHERS");
      expect(JSON.stringify(body).toLowerCase()).not.toMatch(/password|hash/);
    });
  });

  describe("add, change, reset and delete", () => {
    const valid = { fullName: "Aarush M", email: "aarushm@mcciapune.com", password: "aarush@2026", grants: [{ role: "SELF" }] };

    it("adds a login (201), never echoes the password, and records who did it without the password", async () => {
      const response = await createUser(request("POST", valid));
      expect(response.status).toBe(201);
      const text = JSON.stringify(await response.json());
      expect(text).toContain("aarushm@mcciapune.com");
      expect(text).not.toContain("aarush@2026");
      expect(state.audit).toHaveLength(1);
      expect(state.audit[0]).toMatchObject({ paymentAdviceId: null, action: "USER_CREATED", actor: "AI Studio (administrator)" });
      expect(JSON.stringify(state.audit)).not.toContain("aarush@2026");
      expect(JSON.stringify(state.audit)).not.toContain("hashed:");
    });

    it("rejects bad details (400) and a duplicate email (409) without recording anything", async () => {
      expect((await createUser(request("POST", { ...valid, password: "short" }))).status).toBe(400);
      expect((await createUser(request("POST", null))).status).toBe(400);
      expect((await createUser(request("POST", { ...valid, email: "priya.sample@example.com" }))).status).toBe(409);
      expect(state.audit).toHaveLength(0);
    });

    it("changes a login and records it", async () => {
      const response = await patchUser(request("PATCH", { fullName: "Priya S", isActive: false }), ctx(PRIYA));
      expect(response.status).toBe(200);
      expect((await response.json()).user).toMatchObject({ fullName: "Priya S", isActive: false });
      expect(state.audit[0]).toMatchObject({ action: "USER_UPDATED" });
    });

    it("resets a password (the new one is never in the response or the log) and records that it happened", async () => {
      const response = await resetPassword(request("POST", { password: "varsha@2026" }), ctx(PRIYA));
      expect(response.status).toBe(200);
      expect(JSON.stringify(await response.json())).not.toContain("varsha@2026");
      expect(state.audit[0]).toMatchObject({ action: "USER_PASSWORD_RESET" });
      expect(JSON.stringify(state.audit)).not.toContain("varsha@2026");
      expect((await resetPassword(request("POST", { password: "short" }), ctx(PRIYA))).status).toBe(400);
    });

    it("deletes a login and records it; refuses the last administrator and anyone with Cash Receipts (409)", async () => {
      expect((await deleteUser(request("DELETE"), ctx(PRIYA))).status).toBe(200);
      expect(state.audit.at(-1)).toMatchObject({ action: "USER_DELETED" });
      state.audit = [];
      const lastAdmin = await deleteUser(request("DELETE"), ctx("b0000000-0000-4000-8000-000000000001"));
      expect(lastAdmin.status).toBe(409);
      expect((await lastAdmin.json()).code).toBe("LAST_ADMIN");
      const withRecords = await deleteUser(request("DELETE"), ctx(SANA));
      expect(withRecords.status).toBe(409);
      expect((await withRecords.json()).code).toBe("HAS_RECORDS");
      expect(state.audit).toHaveLength(0);
    });

    it("treats an id that is not an id as a login that is not there (404), before touching anything", async () => {
      expect((await patchUser(request("PATCH", { isActive: false }), ctx("not-an-id"))).status).toBe(404);
      expect((await deleteUser(request("DELETE"), ctx("1; drop table admin_users"))).status).toBe(404);
      expect((await resetPassword(request("POST", { password: "abcdefgh1" }), ctx("nope"))).status).toBe(404);
    });
  });

  describe("the preview (outside production, switch off)", () => {
    beforeEach(() => {
      vi.stubEnv("NODE_ENV", "development");
      vi.stubEnv("USER_MANAGEMENT_ENABLED", "");
    });

    it("works on made-up sample people, says so, and writes nothing real (no audit entries, no database)", async () => {
      const list = await (await listUsers()).json();
      expect(list.mode).toBe("preview");
      expect(list.users.every((user: { email: string }) => user.email.endsWith("@example.com"))).toBe(true);

      expect((await createUser(request("POST", { fullName: "Preview Person", email: "preview.person@example.com", password: "preview@2026", grants: [{ role: "SELF" }] }))).status).toBe(201);
      expect((await patchUser(request("PATCH", { fullName: "Priya Preview" }), ctx(PRIYA))).status).toBe(200);
      expect((await resetPassword(request("POST", { password: "preview@2026" }), ctx(PRIYA))).status).toBe(200);
      expect((await deleteUser(request("DELETE"), ctx(PRIYA))).status).toBe(200);
      expect(state.dbCalls).toBe(0);
      expect(state.audit).toHaveLength(0);
    });

    it("still needs a developer account", async () => {
      state.session = { ...ADMIN_SESSION, roles: ["SELF"] };
      expect((await listUsers()).status).toBe(404);
      state.session = ADMIN_SESSION;
      state.account = { email: "owner@example.com", isActive: true };
      expect((await listUsers()).status).toBe(404);
    });
  });
});
