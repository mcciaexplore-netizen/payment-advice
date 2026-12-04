import { asc, eq, inArray, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { adminUsers, adminUserRoles, recommendingAuthorities } from "@/lib/db/schema";
import type { AdminRole } from "@/lib/auth";
import type { GrantRecord, UserStore } from "./store";
import type { AuthorityOption, ManagedUser } from "./types";

/** Postgres "foreign key violation": a row elsewhere still points at this login. */
function isForeignKeyViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; current && depth < 4; depth += 1) {
    if ((current as { code?: string }).code === "23503") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

async function loadUsers(where?: SQL): Promise<ManagedUser[]> {
  const users = await db
    .select({ id: adminUsers.id, fullName: adminUsers.fullName, email: adminUsers.email, isActive: adminUsers.isActive, lastLoginAt: adminUsers.lastLoginAt, createdAt: adminUsers.createdAt })
    .from(adminUsers)
    .where(where)
    .orderBy(asc(adminUsers.fullName));
  if (users.length === 0) return [];
  const grants = await db
    .select({
      adminUserId: adminUserRoles.adminUserId,
      role: adminUserRoles.role,
      recommendingAuthorityId: adminUserRoles.recommendingAuthorityId,
      scopeValue: adminUserRoles.scopeValue,
      authorityName: recommendingAuthorities.authorityName,
    })
    .from(adminUserRoles)
    .leftJoin(recommendingAuthorities, eq(adminUserRoles.recommendingAuthorityId, recommendingAuthorities.id))
    .where(inArray(adminUserRoles.adminUserId, users.map((user) => user.id)));
  return users.map((user) => ({
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
    grants: grants
      .filter((grant) => grant.adminUserId === user.id)
      .map((grant) => ({ role: grant.role as AdminRole, recommendingAuthorityId: grant.recommendingAuthorityId, authorityName: grant.authorityName, scopeValue: grant.scopeValue })),
  }));
}

/** The real logins, in admin_users and admin_user_roles. */
export class DbUserStore implements UserStore {
  async authorities(): Promise<AuthorityOption[]> {
    return db
      .select({ id: recommendingAuthorities.id, authorityName: recommendingAuthorities.authorityName })
      .from(recommendingAuthorities)
      .where(eq(recommendingAuthorities.isActive, true))
      .orderBy(asc(recommendingAuthorities.authorityName));
  }

  list() { return loadUsers(); }
  async get(id: string) { return (await loadUsers(eq(adminUsers.id, id)))[0] ?? null; }
  async findByEmail(email: string) { return (await loadUsers(eq(adminUsers.email, email.toLowerCase())))[0] ?? null; }

  async create(data: { fullName: string; email: string; passwordHash: string; grants: GrantRecord[] }) {
    const id = await db.transaction(async (tx) => {
      // admin_users.role is an old NOT NULL column nothing reads any more (the
      // grants below are the truth); it just gets the first grant's role.
      const [user] = await tx
        .insert(adminUsers)
        .values({ fullName: data.fullName, email: data.email, passwordHash: data.passwordHash, role: data.grants[0].role, isActive: true })
        .returning({ id: adminUsers.id });
      await tx.insert(adminUserRoles).values(data.grants.map((grant) => ({ adminUserId: user.id, role: grant.role, recommendingAuthorityId: grant.recommendingAuthorityId, scopeValue: grant.scopeValue })));
      return user.id;
    });
    return (await this.get(id))!;
  }

  async update(id: string, data: { fullName?: string; email?: string; isActive?: boolean; grants?: GrantRecord[] }) {
    await db.transaction(async (tx) => {
      const fields = {
        ...(data.fullName !== undefined ? { fullName: data.fullName } : {}),
        ...(data.email !== undefined ? { email: data.email } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
      };
      if (Object.keys(fields).length > 0) await tx.update(adminUsers).set(fields).where(eq(adminUsers.id, id));
      if (data.grants) {
        // Replaced as a whole, in one transaction, so a login never ends up half-changed.
        await tx.delete(adminUserRoles).where(eq(adminUserRoles.adminUserId, id));
        await tx.insert(adminUserRoles).values(data.grants.map((grant) => ({ adminUserId: id, role: grant.role, recommendingAuthorityId: grant.recommendingAuthorityId, scopeValue: grant.scopeValue })));
      }
    });
    return this.get(id);
  }

  async setPasswordHash(id: string, passwordHash: string) {
    const rows = await db.update(adminUsers).set({ passwordHash }).where(eq(adminUsers.id, id)).returning({ id: adminUsers.id });
    return rows.length > 0;
  }

  async remove(id: string): Promise<"deleted" | "missing" | "has_records"> {
    try {
      const rows = await db.delete(adminUsers).where(eq(adminUsers.id, id)).returning({ id: adminUsers.id });
      return rows.length > 0 ? "deleted" : "missing";
    } catch (error) {
      if (isForeignKeyViolation(error)) return "has_records";
      throw error;
    }
  }
}
