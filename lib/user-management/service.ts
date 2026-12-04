import type { UserStore, GrantRecord } from "./store";
import type { ManagedUser } from "./types";
import { createUserSchema, resetPasswordSchema, updateUserSchema, type GrantInput } from "./validation";

export type ServiceResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string; code?: string };

const fail = (status: number, error: string, code?: string): { ok: false; status: number; error: string; code?: string } => ({ ok: false, status, error, code });

/** Normalises the grants a form sent into exactly what is stored. */
function toRecords(grants: GrantInput[]): GrantRecord[] {
  return grants.map((grant) => ({ role: grant.role, recommendingAuthorityId: grant.recommendingAuthorityId ?? null, scopeValue: grant.scopeValue ?? null }));
}

const isActiveAdmin = (user: ManagedUser) => user.isActive && user.grants.some((grant) => grant.role === "ALL");

/** The rules for adding, changing and removing logins, the same whichever
 * store (real database or preview memory) sits underneath. `actorId` is the
 * administrator doing it. Two rules protect everyone from a lock-out:
 * you cannot switch off, remove or take "all access" from yourself, and at
 * least one active "all access" administrator always remains. */
export function createUserService(store: UserStore, deps: { hash: (password: string) => Promise<string> }) {
  async function otherActiveAdmins(exceptId: string): Promise<number> {
    return (await store.list()).filter((user) => user.id !== exceptId && isActiveAdmin(user)).length;
  }

  return {
    async list(): Promise<ManagedUser[]> {
      return (await store.list()).sort((a, b) => a.fullName.localeCompare(b.fullName));
    },

    async create(input: unknown): Promise<ServiceResult<ManagedUser>> {
      const parsed = createUserSchema.safeParse(input);
      if (!parsed.success) return fail(400, parsed.error.issues[0]?.message ?? "Invalid details.");
      const { fullName, email, password, grants } = parsed.data;
      if (password.toLowerCase() === email) return fail(400, "The password cannot be the email address.");
      if (await store.findByEmail(email)) return fail(409, "Someone already has a login with this email.", "EMAIL_TAKEN");
      const user = await store.create({ fullName, email, passwordHash: await deps.hash(password), grants: toRecords(grants) });
      return { ok: true, value: user };
    },

    async update(actorId: string, id: string, input: unknown): Promise<ServiceResult<ManagedUser>> {
      const parsed = updateUserSchema.safeParse(input);
      if (!parsed.success) return fail(400, parsed.error.issues[0]?.message ?? "Invalid details.");
      const changes = parsed.data;
      if (Object.keys(changes).length === 0) return fail(400, "Nothing to change.");
      const target = await store.get(id);
      if (!target) return fail(404, "This login no longer exists.");

      if (changes.email && changes.email !== target.email.toLowerCase()) {
        const owner = await store.findByEmail(changes.email);
        if (owner && owner.id !== id) return fail(409, "Someone already has a login with this email.", "EMAIL_TAKEN");
      }

      const staysActive = changes.isActive ?? target.isActive;
      const staysAdmin = (changes.grants ?? target.grants).some((grant) => grant.role === "ALL");
      if (isActiveAdmin(target) && !(staysActive && staysAdmin)) {
        if (id === actorId) return fail(409, "You cannot switch off your own login or take all access from yourself. Ask another administrator.", "SELF_LOCKOUT");
        if ((await otherActiveAdmins(id)) === 0) return fail(409, "At least one active all-access administrator must remain.", "LAST_ADMIN");
      }
      if (id === actorId && changes.isActive === false) return fail(409, "You cannot switch off your own login.", "SELF_LOCKOUT");

      const updated = await store.update(id, {
        ...(changes.fullName !== undefined ? { fullName: changes.fullName } : {}),
        ...(changes.email !== undefined ? { email: changes.email } : {}),
        ...(changes.isActive !== undefined ? { isActive: changes.isActive } : {}),
        ...(changes.grants ? { grants: toRecords(changes.grants) } : {}),
      });
      return updated ? { ok: true, value: updated } : fail(404, "This login no longer exists.");
    },

    async resetPassword(id: string, input: unknown): Promise<ServiceResult<null>> {
      const parsed = resetPasswordSchema.safeParse(input);
      if (!parsed.success) return fail(400, parsed.error.issues[0]?.message ?? "Invalid password.");
      const target = await store.get(id);
      if (!target) return fail(404, "This login no longer exists.");
      if (parsed.data.password.toLowerCase() === target.email.toLowerCase()) return fail(400, "The password cannot be the email address.");
      return (await store.setPasswordHash(id, await deps.hash(parsed.data.password))) ? { ok: true, value: null } : fail(404, "This login no longer exists.");
    },

    async remove(actorId: string, id: string): Promise<ServiceResult<ManagedUser>> {
      const target = await store.get(id);
      if (!target) return fail(404, "This login no longer exists.");
      if (id === actorId) return fail(409, "You cannot delete your own login.", "SELF_LOCKOUT");
      if (isActiveAdmin(target) && (await otherActiveAdmins(id)) === 0) return fail(409, "At least one active all-access administrator must remain.", "LAST_ADMIN");
      const outcome = await store.remove(id);
      if (outcome === "missing") return fail(404, "This login no longer exists.");
      if (outcome === "has_records") return fail(409, "This person has issued Cash Receipts, so the login cannot be deleted. Switch it off instead; they will no longer be able to sign in.", "HAS_RECORDS");
      return { ok: true, value: target };
    },
  };
}

export type UserService = ReturnType<typeof createUserService>;
