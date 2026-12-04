import type { AdminRole } from "@/lib/auth";
import { BRANCH_OPTIONS, DEPARTMENT_OPTIONS } from "@/lib/validation/payment-advice";

/** One access grant on a login (a row of admin_user_roles). */
export type RoleGrant = {
  role: AdminRole;
  recommendingAuthorityId: string | null;
  /** Name of the linked authority, for display only. */
  authorityName?: string | null;
  scopeValue: string | null;
};

/** A login as the Users screen sees it. Never carries a password or hash. */
export type ManagedUser = {
  id: string;
  fullName: string;
  email: string;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  grants: RoleGrant[];
};

export type AuthorityOption = { id: string; authorityName: string };

/** What each access type is called, what it allows, and what else it needs. */
export type RoleOption = {
  role: AdminRole;
  label: string;
  description: string;
  needs: "authority" | "branch" | "department" | null;
};

export const ROLE_OPTIONS: readonly RoleOption[] = [
  { role: "SELF", label: "Staff", description: "Opens the forms and sees only their own submissions (My Submissions).", needs: null },
  { role: "ALL", label: "Finance Admin: all access", description: "Everything in Finance Admin: both queues, vendors, staff, and these Settings.", needs: null },
  { role: "PAYMENT_ADVICE", label: "Finance Admin: Payment Advice", description: "Finance Admin, with the Payment Advice (NEFT) queue as the default.", needs: null },
  { role: "CASH_VOUCHER", label: "Finance Admin: Cash Vouchers", description: "Finance Admin, with the Cash Voucher queue as the default.", needs: null },
  { role: "AUTHORITY", label: "Recommending Authority", description: "Reviews and recommends the submissions assigned to this authority.", needs: "authority" },
  { role: "BRANCH", label: "Branch team dashboard", description: "Sees every submission from one branch.", needs: "branch" },
  { role: "DEPARTMENT", label: "Department team dashboard", description: "Sees every submission from one department.", needs: "department" },
  { role: "CASH_RECEIPT", label: "Cash Receipt issuer", description: "Issues and views Cash Receipts for one branch.", needs: "branch" },
];

export const BRANCH_CHOICES: readonly string[] = BRANCH_OPTIONS;
/** "OTHERS" is a form choice, not a department a team dashboard can follow. */
export const DEPARTMENT_CHOICES: readonly string[] = DEPARTMENT_OPTIONS.filter((department) => department !== "OTHERS");

export function roleLabel(role: AdminRole): string {
  return ROLE_OPTIONS.find((option) => option.role === role)?.label ?? role;
}

/** Short text for one grant, e.g. "Authority: Head Admin" or "Branch: SB Road Office". */
export function grantSummary(grant: RoleGrant): string {
  switch (grant.role) {
    case "SELF": return "Staff";
    case "ALL": return "Finance: all access";
    case "PAYMENT_ADVICE": return "Finance: Payment Advice";
    case "CASH_VOUCHER": return "Finance: Cash Vouchers";
    case "AUTHORITY": return `Authority: ${grant.authorityName ?? "assigned authority"}`;
    case "BRANCH": return `Branch: ${grant.scopeValue ?? ""}`;
    case "DEPARTMENT": return `Department: ${grant.scopeValue ?? ""}`;
    case "CASH_RECEIPT": return `Cash Receipts: ${grant.scopeValue ?? ""}`;
  }
}
