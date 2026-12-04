import type { AuthorityOption, ManagedUser, RoleGrant } from "./types";

/** A grant as it is written: what the role needs, nothing for display. */
export type GrantRecord = Pick<RoleGrant, "role" | "recommendingAuthorityId" | "scopeValue">;

/** Where logins live. The real one (db-store.ts) reads and writes the
 * database; the in-memory one below backs the local preview, so trying the
 * screen can never change a real account. The business rules (service.ts)
 * run the same on both. */
export interface UserStore {
  authorities(): Promise<AuthorityOption[]>;
  list(): Promise<ManagedUser[]>;
  get(id: string): Promise<ManagedUser | null>;
  findByEmail(email: string): Promise<ManagedUser | null>;
  create(data: { fullName: string; email: string; passwordHash: string; grants: GrantRecord[] }): Promise<ManagedUser>;
  update(id: string, data: { fullName?: string; email?: string; isActive?: boolean; grants?: GrantRecord[] }): Promise<ManagedUser | null>;
  setPasswordHash(id: string, passwordHash: string): Promise<boolean>;
  /** "has_records": the person has issued records (Cash Receipts) that point at
   * the login, so it can only be switched off, not deleted. */
  remove(id: string): Promise<"deleted" | "missing" | "has_records">;
}

const SAMPLE_AUTHORITIES: AuthorityOption[] = [
  { id: "a0000000-0000-4000-8000-000000000001", authorityName: "Head Admin (sample)" },
  { id: "a0000000-0000-4000-8000-000000000002", authorityName: "Secretary General (sample)" },
  { id: "a0000000-0000-4000-8000-000000000003", authorityName: "Director General (sample)" },
];

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

function sample(id: number, fullName: string, email: string, grants: GrantRecord[], extra: { isActive?: boolean; lastLoginDaysAgo?: number | null } = {}): ManagedUser {
  return {
    id: `b0000000-0000-4000-8000-${String(id).padStart(12, "0")}`,
    fullName,
    email,
    isActive: extra.isActive ?? true,
    lastLoginAt: extra.lastLoginDaysAgo === null ? null : ago(extra.lastLoginDaysAgo ?? id),
    createdAt: ago(60 + id),
    grants: grants.map((grant) => ({ ...grant, authorityName: SAMPLE_AUTHORITIES.find((authority) => authority.id === grant.recommendingAuthorityId)?.authorityName ?? null })),
  };
}

const none = { recommendingAuthorityId: null, scopeValue: null };
const SAMPLE_USERS: ManagedUser[] = [
  // The only "all access" sample, so trying to remove it shows the last-administrator safeguard.
  sample(1, "Rohan Kulkarni (sample admin)", "rohan.sample@example.com", [{ role: "ALL", ...none }], { lastLoginDaysAgo: 0 }),
  sample(2, "Priya Sharma (sample)", "priya.sample@example.com", [{ role: "SELF", ...none }]),
  sample(3, "Amit Patil (sample)", "amit.sample@example.com", [{ role: "PAYMENT_ADVICE", ...none }], { lastLoginDaysAgo: 1 }),
  sample(4, "Sana Mulla (sample)", "sana.sample@example.com", [{ role: "CASH_VOUCHER", ...none }, { role: "CASH_RECEIPT", recommendingAuthorityId: null, scopeValue: "SB Road Office" }], { lastLoginDaysAgo: 2 }),
  sample(5, "Anita Deshmukh (sample)", "anita.sample@example.com", [{ role: "AUTHORITY", recommendingAuthorityId: SAMPLE_AUTHORITIES[0].id, scopeValue: null }, { role: "SELF", ...none }], { lastLoginDaysAgo: 3 }),
  sample(6, "Vikram Patil (sample)", "vikram.sample@example.com", [{ role: "BRANCH", recommendingAuthorityId: null, scopeValue: "Tilak Road Office" }], { lastLoginDaysAgo: 5 }),
  sample(7, "Neha Joshi (sample)", "neha.sample@example.com", [{ role: "DEPARTMENT", recommendingAuthorityId: null, scopeValue: "CBP" }], { lastLoginDaysAgo: 8 }),
  sample(8, "Kavita Rane (sample)", "kavita.sample@example.com", [{ role: "SELF", ...none }], { isActive: false, lastLoginDaysAgo: 90 }),
  sample(9, "Imran Shaikh (sample)", "imran.sample@example.com", [{ role: "SELF", ...none }], { lastLoginDaysAgo: null }),
];
/** Sample people who "have issued Cash Receipts", to show why a delete can be refused. */
const SAMPLE_WITH_RECORDS = new Set([SAMPLE_USERS[3].id]);

function withAuthorityName(grant: GrantRecord): RoleGrant {
  return { ...grant, authorityName: SAMPLE_AUTHORITIES.find((authority) => authority.id === grant.recommendingAuthorityId)?.authorityName ?? null };
}

/** In-memory store with made-up people. Resets when the dev server restarts. */
export class MemoryUserStore implements UserStore {
  private users: ManagedUser[] = SAMPLE_USERS.map((user) => ({ ...user, grants: [...user.grants] }));
  private withRecords = new Set(SAMPLE_WITH_RECORDS);
  private counter = 100;

  async authorities() { return SAMPLE_AUTHORITIES; }
  async list() { return this.users.map((user) => ({ ...user })); }
  async get(id: string) { return this.users.find((user) => user.id === id) ?? null; }
  async findByEmail(email: string) { return this.users.find((user) => user.email.toLowerCase() === email.toLowerCase()) ?? null; }

  async create(data: { fullName: string; email: string; passwordHash: string; grants: GrantRecord[] }) {
    this.counter += 1;
    const user: ManagedUser = {
      id: `b0000000-0000-4000-8000-${String(this.counter).padStart(12, "0")}`,
      fullName: data.fullName,
      email: data.email,
      isActive: true,
      lastLoginAt: null,
      createdAt: new Date().toISOString(),
      grants: data.grants.map(withAuthorityName),
    };
    this.users.push(user);
    return { ...user };
  }

  async update(id: string, data: { fullName?: string; email?: string; isActive?: boolean; grants?: GrantRecord[] }) {
    const user = this.users.find((entry) => entry.id === id);
    if (!user) return null;
    if (data.fullName !== undefined) user.fullName = data.fullName;
    if (data.email !== undefined) user.email = data.email;
    if (data.isActive !== undefined) user.isActive = data.isActive;
    if (data.grants) user.grants = data.grants.map(withAuthorityName);
    return { ...user };
  }

  async setPasswordHash(id: string) { return this.users.some((user) => user.id === id); }

  async remove(id: string) {
    const at = this.users.findIndex((user) => user.id === id);
    if (at < 0) return "missing" as const;
    if (this.withRecords.has(id)) return "has_records" as const;
    this.users.splice(at, 1);
    return "deleted" as const;
  }
}

const globalForPreview = globalThis as unknown as { __userManagementPreviewStore?: MemoryUserStore };
/** One shared preview store per server process, kept across hot reloads. */
export function previewStore(): MemoryUserStore {
  return (globalForPreview.__userManagementPreviewStore ??= new MemoryUserStore());
}
