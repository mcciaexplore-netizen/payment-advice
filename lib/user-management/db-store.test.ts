import { beforeEach, describe, expect, it, vi } from "vitest";

/** The real-database store, against a recording fake: what it writes, that
 * changes happen in one transaction, and how a blocked delete is told apart
 * from a real failure. */
const state = vi.hoisted(() => ({
  users: [] as unknown[],
  grants: [] as unknown[],
  calls: [] as Array<{ op: string; table?: unknown; values?: unknown }>,
  transactions: 0,
  deleteRows: [{ id: "b0000000-0000-4000-8000-000000000002" }] as unknown[],
  deleteError: null as unknown,
  inTransaction: false,
  callsInTransaction: [] as string[],
}));

vi.mock("@/lib/db", async () => {
  const schema = await vi.importActual<typeof import("@/lib/db/schema")>("@/lib/db/schema");
  const record = (op: string, table?: unknown, values?: unknown) => {
    state.calls.push({ op, table, values });
    if (state.inTransaction) state.callsInTransaction.push(op);
  };
  const writer = {
    insert: (table: unknown) => ({
      values: (values: unknown) => {
        record("insert", table, values);
        const result = table === schema.adminUsers ? [{ id: "b0000000-0000-4000-8000-000000000100" }] : [];
        const node: Record<string, unknown> = { returning: async () => result };
        node.then = (resolve: (value: unknown) => unknown) => Promise.resolve(undefined).then(resolve);
        return node;
      },
    }),
    update: (table: unknown) => ({
      set: (values: unknown) => ({
        where: () => {
          record("update", table, values);
          const node: Record<string, unknown> = { returning: async () => [{ id: "x" }] };
          node.then = (resolve: (value: unknown) => unknown) => Promise.resolve(undefined).then(resolve);
          return node;
        },
      }),
    }),
    delete: (table: unknown) => ({
      where: () => {
        record("delete", table);
        const node: Record<string, unknown> = {
          returning: async () => { if (state.deleteError) throw state.deleteError; return state.deleteRows; },
        };
        node.then = (resolve: (value: unknown) => unknown) => Promise.resolve(undefined).then(resolve);
        return node;
      },
    }),
  };
  return {
    db: {
      ...writer,
      select: () => {
        const query: { table?: unknown } = {};
        const node: Record<string, unknown> = {};
        node.from = (table: unknown) => { query.table = table; return node; };
        for (const method of ["leftJoin", "where", "orderBy"]) node[method] = () => node;
        node.then = (resolve: (value: unknown) => unknown) => Promise.resolve(query.table === schema.adminUsers ? state.users : state.grants).then(resolve);
        return node;
      },
      transaction: async (callback: (tx: typeof writer) => unknown) => {
        state.transactions += 1;
        state.inTransaction = true;
        try { return await callback(writer); } finally { state.inTransaction = false; }
      },
    },
  };
});

import { adminUserRoles, adminUsers } from "@/lib/db/schema";
import { DbUserStore } from "./db-store";

const ID = "b0000000-0000-4000-8000-000000000100";
const when = new Date("2026-11-17T10:34:08.889Z");
const stored = (over: Record<string, unknown> = {}) => ({ id: ID, fullName: "Aarush M", email: "aarushm@mcciapune.com", isActive: true, lastLoginAt: when, createdAt: when, ...over });

describe("DbUserStore", () => {
  beforeEach(() => {
    state.users = [stored()];
    state.grants = [{ adminUserId: ID, role: "AUTHORITY", recommendingAuthorityId: "a0000000-0000-4000-8000-000000000001", scopeValue: null, authorityName: "Head Admin" }, { adminUserId: ID, role: "SELF", recommendingAuthorityId: null, scopeValue: null, authorityName: null }];
    state.calls = [];
    state.transactions = 0;
    state.deleteRows = [{ id: ID }];
    state.deleteError = null;
    state.callsInTransaction = [];
  });

  it("reads a login with its grants and authority name, dates as text, and no password hash", async () => {
    const [user] = await new DbUserStore().list();
    expect(user).toEqual({
      id: ID, fullName: "Aarush M", email: "aarushm@mcciapune.com", isActive: true, lastLoginAt: when.toISOString(), createdAt: when.toISOString(),
      grants: [
        { role: "AUTHORITY", recommendingAuthorityId: "a0000000-0000-4000-8000-000000000001", authorityName: "Head Admin", scopeValue: null },
        { role: "SELF", recommendingAuthorityId: null, authorityName: null, scopeValue: null },
      ],
    });
    expect(JSON.stringify(user)).not.toMatch(/hash/i);
    expect(await new DbUserStore().get("nobody")).toMatchObject({ id: ID }); // the fake returns its one row; the query itself filters
  });

  it("returns no one (and skips the grants query) when there are no logins", async () => {
    state.users = [];
    expect(await new DbUserStore().list()).toEqual([]);
  });

  it("creates the login and every grant in ONE transaction, with the first grant's role in the old role column", async () => {
    const created = await new DbUserStore().create({ fullName: "Aarush M", email: "aarushm@mcciapune.com", passwordHash: "bcrypt-hash", grants: [{ role: "SELF", recommendingAuthorityId: null, scopeValue: null }, { role: "BRANCH", recommendingAuthorityId: null, scopeValue: "SB Road Office" }] });
    expect(state.transactions).toBe(1);
    const inserts = state.calls.filter((call) => call.op === "insert");
    expect(inserts[0]).toMatchObject({ table: adminUsers, values: { fullName: "Aarush M", email: "aarushm@mcciapune.com", passwordHash: "bcrypt-hash", role: "SELF", isActive: true } });
    expect(inserts[1]).toMatchObject({ table: adminUserRoles });
    expect(inserts[1].values).toEqual([
      { adminUserId: ID, role: "SELF", recommendingAuthorityId: null, scopeValue: null },
      { adminUserId: ID, role: "BRANCH", recommendingAuthorityId: null, scopeValue: "SB Road Office" },
    ]);
    expect(state.callsInTransaction).toEqual(["insert", "insert"]);
    expect(created.id).toBe(ID);
  });

  it("changes only the fields given, and replaces the grants as a whole, all in one transaction", async () => {
    await new DbUserStore().update(ID, { isActive: false, grants: [{ role: "SELF", recommendingAuthorityId: null, scopeValue: null }] });
    expect(state.transactions).toBe(1);
    expect(state.calls.map((call) => call.op)).toEqual(["update", "delete", "insert"]);
    expect(state.calls[0]).toMatchObject({ table: adminUsers, values: { isActive: false } });
    expect(state.calls[1]).toMatchObject({ table: adminUserRoles });
    expect(state.calls[2].values).toEqual([{ adminUserId: ID, role: "SELF", recommendingAuthorityId: null, scopeValue: null }]);
    expect(state.callsInTransaction).toEqual(["update", "delete", "insert"]);
  });

  it("leaves the grants alone when only the name changes", async () => {
    await new DbUserStore().update(ID, { fullName: "Aarush Mehta" });
    expect(state.calls.map((call) => call.op)).toEqual(["update"]);
    expect(state.calls[0].values).toEqual({ fullName: "Aarush Mehta" });
  });

  it("sets only the password hash", async () => {
    expect(await new DbUserStore().setPasswordHash(ID, "new-hash")).toBe(true);
    expect(state.calls[0]).toMatchObject({ op: "update", table: adminUsers, values: { passwordHash: "new-hash" } });
  });

  describe("delete", () => {
    it("deletes, and reports a login that is already gone", async () => {
      expect(await new DbUserStore().remove(ID)).toBe("deleted");
      state.deleteRows = [];
      expect(await new DbUserStore().remove(ID)).toBe("missing");
    });

    it("tells a login that issued records (database foreign key error 23503, possibly wrapped) from a real failure", async () => {
      state.deleteError = Object.assign(new Error("update or delete violates foreign key constraint"), { code: "23503" });
      expect(await new DbUserStore().remove(ID)).toBe("has_records");
      state.deleteError = new Error("query failed", { cause: Object.assign(new Error("fk"), { code: "23503" }) });
      expect(await new DbUserStore().remove(ID)).toBe("has_records");
      state.deleteError = Object.assign(new Error("connection reset"), { code: "08006" });
      await expect(new DbUserStore().remove(ID)).rejects.toThrow("connection reset");
    });
  });
});
