import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** The signed-in person's starting values for the Submitter section, against a
 * fake DB. What matters: history is found by the login EMAIL only (never by
 * name), every field is validated before being offered, and any failure falls
 * back to an ordinary empty form. */
const state = vi.hoisted(() => ({
  session: null as null | { adminUserId: string },
  account: [] as unknown[],
  history: [] as unknown[],
  fail: false,
  queries: [] as Array<{ table: unknown; where?: unknown; joined: unknown[]; limit?: number }>,
}));

vi.mock("@/lib/admin-session", () => ({ getAdminSession: async () => state.session }));
vi.mock("@/lib/db", async () => {
  const schema = await vi.importActual<typeof import("@/lib/db/schema")>("@/lib/db/schema");
  return {
    db: {
      select: () => {
        if (state.fail) throw new Error("database unavailable");
        const query: { table: unknown; where?: unknown; joined: unknown[]; limit?: number } = { table: undefined, joined: [] };
        state.queries.push(query);
        const node: Record<string, unknown> = {};
        node.from = (table: unknown) => { query.table = table; return node; };
        node.leftJoin = (table: unknown) => { query.joined.push(table); return node; };
        node.where = (condition: unknown) => { query.where = condition; return node; };
        node.orderBy = () => node;
        node.limit = (count: number) => {
          query.limit = count;
          return Promise.resolve(query.table === schema.adminUsers ? state.account : state.history);
        };
        return node;
      },
    },
  };
});

import { adminUsers, paymentAdvices } from "@/lib/db/schema";
import { loadSubmitterPrefill } from "./submitter-prefill";

const ACCOUNT = { fullName: "Mahesh Kabadi", email: "Maheshk@mcciapune.com " };
const HISTORY = {
  name: "Mahesh K",
  department: "MEMBERSHIP",
  branch: "SB Road Office",
  authorityId: "auth-1",
  authorityActive: true,
};

describe("loadSubmitterPrefill", () => {
  beforeEach(() => {
    state.session = { adminUserId: "user-1" };
    state.account = [ACCOUNT];
    state.history = [HISTORY];
    state.fail = false;
    state.queries = [];
  });

  it("does nothing, and reads nothing, when nobody is signed in", async () => {
    state.session = null;
    expect(await loadSubmitterPrefill()).toBeUndefined();
    expect(state.queries).toHaveLength(0);
  });

  it("fills name, email, department, branch and authority from the latest earlier submission", async () => {
    expect(await loadSubmitterPrefill()).toEqual({
      submittedByName: "Mahesh K",
      submittedByEmail: "Maheshk@mcciapune.com",
      submittedByDepartment: "MEMBERSHIP",
      branch: "SB Road Office",
      recommendingAuthorityId: "auth-1",
    });
  });

  it("finds earlier submissions by the login email alone, ignoring case and spaces, and takes only the latest", async () => {
    await loadSubmitterPrefill();
    const advice = state.queries.find((query) => query.table === paymentAdvices)!;
    expect(advice.limit).toBe(1);
    const { sql, params } = new PgDialect().sqlToQuery(advice.where as never);
    expect(sql).toContain('lower(trim("payment_advices"."submitted_by_email"))');
    expect(params).toEqual(["maheshk@mcciapune.com"]);
    // The signed-in account is looked up by id, never by anything typed on a form.
    expect(state.queries.find((query) => query.table === adminUsers)!.limit).toBe(1);
  });

  it("without any earlier submission, offers just the account name and login email", async () => {
    state.history = [];
    expect(await loadSubmitterPrefill()).toEqual({
      submittedByName: "Mahesh Kabadi",
      submittedByEmail: "Maheshk@mcciapune.com",
    });
  });

  it("leaves out anything that is no longer valid: a retired branch, an inactive authority, a blank department", async () => {
    state.history = [{ ...HISTORY, department: "  ", branch: "Old Branch", authorityActive: false }];
    expect(await loadSubmitterPrefill()).toEqual({
      submittedByName: "Mahesh K",
      submittedByEmail: "Maheshk@mcciapune.com",
    });
    state.history = [{ ...HISTORY, branch: null, authorityId: null, authorityActive: null }];
    const prefill = await loadSubmitterPrefill();
    expect(prefill).toEqual({ submittedByName: "Mahesh K", submittedByEmail: "Maheshk@mcciapune.com", submittedByDepartment: "MEMBERSHIP" });
    expect(prefill).not.toHaveProperty("branch");
    expect(prefill).not.toHaveProperty("recommendingAuthorityId");
  });

  it("falls back to the account name when the earlier submission has a blank name", async () => {
    state.history = [{ ...HISTORY, name: "   " }];
    expect((await loadSubmitterPrefill())?.submittedByName).toBe("Mahesh Kabadi");
  });

  it("gives an ordinary empty form when the account is missing or the database fails", async () => {
    state.account = [];
    expect(await loadSubmitterPrefill()).toBeUndefined();
    state.account = [ACCOUNT];
    state.fail = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(await loadSubmitterPrefill()).toBeUndefined();
    warn.mockRestore();
  });
});
