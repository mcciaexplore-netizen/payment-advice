import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ rows: [] as unknown[], fail: false, selects: 0 }));
vi.mock("@/lib/db", () => ({
  db: {
    select: () => {
      state.selects += 1;
      if (state.fail) throw new Error("relation reimbursements does not exist");
      return { from: () => ({ where: async () => state.rows }) };
    },
  },
}));

import { reimbursementEnabled, reimbursementEntryVisible, reimbursementIdsAmong } from "./reimbursement";

describe("Reimbursement switch", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is off unless REIMBURSEMENT_ENABLED is exactly 'true'", () => {
    for (const value of [undefined, "", "1", "TRUE", "yes", "false"]) {
      vi.stubEnv("REIMBURSEMENT_ENABLED", value as string);
      expect(reimbursementEnabled()).toBe(false);
    }
    vi.stubEnv("REIMBURSEMENT_ENABLED", "true");
    expect(reimbursementEnabled()).toBe(true);
  });

  it("is hidden in production until switched on, and always visible (as a preview) in development", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("REIMBURSEMENT_ENABLED", "");
    expect(reimbursementEntryVisible()).toBe(false);
    vi.stubEnv("REIMBURSEMENT_ENABLED", "true");
    expect(reimbursementEntryVisible()).toBe(true);
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("REIMBURSEMENT_ENABLED", "");
    expect(reimbursementEntryVisible()).toBe(true);
  });
});

describe("reimbursementIdsAmong", () => {
  beforeEach(() => { state.rows = [{ id: "a" }, { id: "c" }]; state.fail = false; state.selects = 0; });
  afterEach(() => vi.unstubAllEnvs());

  it("never touches the database while the switch is off, because the table may not exist yet", async () => {
    vi.stubEnv("REIMBURSEMENT_ENABLED", "");
    expect((await reimbursementIdsAmong(["a", "b"])).size).toBe(0);
    expect(state.selects).toBe(0);
  });

  it("returns exactly the ids that are reimbursements, and skips the query for an empty list", async () => {
    vi.stubEnv("REIMBURSEMENT_ENABLED", "true");
    expect([...(await reimbursementIdsAmong(["a", "b", "c"]))]).toEqual(["a", "c"]);
    expect((await reimbursementIdsAmong([])).size).toBe(0);
    expect(state.selects).toBe(1);
  });

  it("only drops the label when the lookup fails, never the page", async () => {
    vi.stubEnv("REIMBURSEMENT_ENABLED", "true");
    state.fail = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect((await reimbursementIdsAmong(["a"])).size).toBe(0);
    warn.mockRestore();
  });
});
