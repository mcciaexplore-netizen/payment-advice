import { beforeEach, describe, expect, it, vi } from "vitest";
import { createUserService } from "./service";
import { MemoryUserStore } from "./store";

/** The rules for adding, changing and removing logins, on the in-memory store
 * (the same one the local preview uses). */
const hash = vi.fn(async (password: string) => `hashed:${password}`);
const ADMIN = "b0000000-0000-4000-8000-000000000001"; // the only all-access sample
const PRIYA = "b0000000-0000-4000-8000-000000000002"; // Staff
const SANA = "b0000000-0000-4000-8000-000000000004"; // has issued Cash Receipts
const AUTHORITY = "a0000000-0000-4000-8000-000000000001";

let store: MemoryUserStore;
let service: ReturnType<typeof createUserService>;
const staff = { role: "SELF" as const };

beforeEach(() => {
  hash.mockClear();
  store = new MemoryUserStore();
  service = createUserService(store, { hash });
});

describe("add a user", () => {
  const valid = { fullName: "  Aarush M  ", email: "  AarushM@MCCIAPUNE.com ", password: "aarush@2026", grants: [staff] };

  it("creates the login with a tidy name and a lower-case email, and stores only a hash", async () => {
    const result = await service.create(valid);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({ fullName: "Aarush M", email: "aarushm@mcciapune.com", isActive: true, lastLoginAt: null });
    expect(result.value.grants).toEqual([{ role: "SELF", recommendingAuthorityId: null, authorityName: null, scopeValue: null }]);
    expect(hash).toHaveBeenCalledWith("aarush@2026");
    // Nothing a person (or the browser) sees can carry the password.
    expect(JSON.stringify(result.value)).not.toContain("aarush@2026");
    expect(Object.keys(result.value).sort()).toEqual(["createdAt", "email", "fullName", "grants", "id", "isActive", "lastLoginAt"]);
  });

  it("refuses an email that already has a login, whatever its letter case", async () => {
    const result = await service.create({ ...valid, email: "PRIYA.sample@example.com" });
    expect(result).toMatchObject({ ok: false, status: 409, code: "EMAIL_TAKEN" });
    expect(hash).not.toHaveBeenCalled();
  });

  it("checks the details before anything is saved", async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ password: "short" }, "at least 8"],
      [{ password: "x".repeat(73) }, "at most 72"],
      [{ email: "not-an-email" }, "valid email"],
      [{ fullName: " " }, "name"],
      [{ grants: [] }, "at least one"],
      [{ grants: [staff, staff] }, "only be given once"],
      [{ grants: [{ role: "AUTHORITY" }] }, "authority"],
      [{ grants: [{ role: "BRANCH", scopeValue: "Mumbai Office" }] }, "branch"],
      [{ grants: [{ role: "DEPARTMENT" }] }, "department"],
      [{ grants: [{ role: "SELF", scopeValue: "SB Road Office" }] }, "no branch or department"],
      [{ grants: [{ role: "SELF", recommendingAuthorityId: AUTHORITY }] }, "only applies"],
      [{ password: "aarushm@mcciapune.com" }, "cannot be the email"],
    ];
    for (const [override, expected] of cases) {
      const result = await service.create({ ...valid, ...override });
      expect(result.ok, JSON.stringify(override)).toBe(false);
      if (!result.ok) { expect(result.status).toBe(400); expect(result.error.toLowerCase()).toContain(expected.toLowerCase()); }
    }
    expect((await service.list()).some((user) => user.email === "aarushm@mcciapune.com")).toBe(false);
  });

  it("accepts every access type with what it needs (authority, branch, department)", async () => {
    const result = await service.create({
      ...valid,
      grants: [
        { role: "AUTHORITY", recommendingAuthorityId: AUTHORITY },
        { role: "BRANCH", scopeValue: "SB Road Office" },
        { role: "DEPARTMENT", scopeValue: "CBP" },
        { role: "CASH_RECEIPT", scopeValue: "Hadapsar Office" },
        { role: "PAYMENT_ADVICE" },
      ],
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.grants.find((grant) => grant.role === "AUTHORITY")?.authorityName).toContain("Head Admin");
  });
});

describe("edit a user", () => {
  it("changes the name, email, access and on/off state", async () => {
    const result = await service.update(ADMIN, PRIYA, { fullName: "Priya S", email: "Priya.New@example.com", isActive: false, grants: [{ role: "BRANCH", scopeValue: "SB Road Office" }] });
    expect(result).toMatchObject({ ok: true, value: { fullName: "Priya S", email: "priya.new@example.com", isActive: false } });
    if (result.ok) expect(result.value.grants).toEqual([{ role: "BRANCH", recommendingAuthorityId: null, authorityName: null, scopeValue: "SB Road Office" }]);
  });

  it("will not give someone another person's email, but lets them keep their own", async () => {
    expect(await service.update(ADMIN, PRIYA, { email: "amit.sample@example.com" })).toMatchObject({ ok: false, status: 409, code: "EMAIL_TAKEN" });
    expect((await service.update(ADMIN, PRIYA, { email: "PRIYA.sample@example.com", fullName: "Priya Again" })).ok).toBe(true);
  });

  it("reports a missing login, an empty change and bad details", async () => {
    expect(await service.update(ADMIN, "b0000000-0000-4000-8000-000000009999", { fullName: "Nobody" })).toMatchObject({ ok: false, status: 404 });
    expect(await service.update(ADMIN, PRIYA, {})).toMatchObject({ ok: false, status: 400 });
    expect(await service.update(ADMIN, PRIYA, { grants: [] })).toMatchObject({ ok: false, status: 400 });
  });

  it("never locks everyone out: you cannot switch off or demote yourself, and the last all-access administrator stays", async () => {
    expect(await service.update(ADMIN, ADMIN, { isActive: false })).toMatchObject({ ok: false, status: 409, code: "SELF_LOCKOUT" });
    expect(await service.update(ADMIN, ADMIN, { grants: [staff] })).toMatchObject({ ok: false, status: 409, code: "SELF_LOCKOUT" });
    // Another administrator cannot remove the only one either.
    expect(await service.update(PRIYA, ADMIN, { grants: [staff] })).toMatchObject({ ok: false, status: 409, code: "LAST_ADMIN" });
    expect(await service.update(PRIYA, ADMIN, { isActive: false })).toMatchObject({ ok: false, status: 409, code: "LAST_ADMIN" });
    // Editing yourself in a harmless way is fine.
    expect((await service.update(ADMIN, ADMIN, { fullName: "Rohan K" })).ok).toBe(true);
  });

  it("allows demoting an administrator once another active one exists", async () => {
    await service.update(ADMIN, PRIYA, { grants: [{ role: "ALL" }] });
    expect((await service.update(PRIYA, ADMIN, { grants: [staff] })).ok).toBe(true);
    // Now Priya is the only one again.
    expect(await service.update(ADMIN, PRIYA, { isActive: false })).toMatchObject({ ok: false, status: 409, code: "LAST_ADMIN" });
  });

  it("does not count a switched-off administrator as one that remains", async () => {
    await service.update(ADMIN, PRIYA, { grants: [{ role: "ALL" }], isActive: false });
    expect(await service.update(PRIYA, ADMIN, { grants: [staff] })).toMatchObject({ ok: false, status: 409, code: "LAST_ADMIN" });
  });
});

describe("reset a password", () => {
  it("stores a hash of a valid password and refuses a short one or the email", async () => {
    expect(await service.resetPassword(PRIYA, { password: "short" })).toMatchObject({ ok: false, status: 400 });
    expect(await service.resetPassword(PRIYA, { password: "priya.sample@example.com" })).toMatchObject({ ok: false, status: 400 });
    expect(hash).not.toHaveBeenCalled();
    expect((await service.resetPassword(PRIYA, { password: "varsha@2026" })).ok).toBe(true);
    expect(hash).toHaveBeenCalledWith("varsha@2026");
    expect(await service.resetPassword("b0000000-0000-4000-8000-000000009999", { password: "varsha@2026" })).toMatchObject({ ok: false, status: 404 });
  });
});

describe("delete a user", () => {
  it("deletes an ordinary login", async () => {
    expect((await service.remove(ADMIN, PRIYA)).ok).toBe(true);
    expect((await service.list()).some((user) => user.id === PRIYA)).toBe(false);
  });

  it("refuses to delete yourself, the last all-access administrator, a missing login, or someone who has issued Cash Receipts", async () => {
    expect(await service.remove(ADMIN, ADMIN)).toMatchObject({ ok: false, status: 409, code: "SELF_LOCKOUT" });
    expect(await service.remove(PRIYA, ADMIN)).toMatchObject({ ok: false, status: 409, code: "LAST_ADMIN" });
    expect(await service.remove(ADMIN, "b0000000-0000-4000-8000-000000009999")).toMatchObject({ ok: false, status: 404 });
    expect(await service.remove(ADMIN, SANA)).toMatchObject({ ok: false, status: 409, code: "HAS_RECORDS" });
    expect((await service.list()).some((user) => user.id === SANA)).toBe(true);
  });

  it("lists people by name", async () => {
    const names = (await service.list()).map((user) => user.fullName);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });
});
