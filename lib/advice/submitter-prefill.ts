import { desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { adminUsers, paymentAdvices, recommendingAuthorities } from "@/lib/db/schema";
import { getAdminSession } from "@/lib/admin-session";
import { BRANCH_OPTIONS, type PaymentAdviceFormInput } from "@/lib/validation/payment-advice";

/** The "1. Submitter details" fields the form can start with. Only keys that
 * have a real value are present, so spreading this into the form defaults
 * never overwrites something with `undefined`. */
export type SubmitterPrefill = Partial<
  Pick<
    PaymentAdviceFormInput,
    "submittedByName" | "submittedByEmail" | "submittedByDepartment" | "branch" | "recommendingAuthorityId"
  >
>;

/** Starting values for the Submitter section of a NEW Payment Advice, Cash
 * Voucher or Advance form, for the person who is signed in.
 *
 * Everyone reaches these forms through the Payment Desk sign-in, so we know
 * who is asking. We find their earlier submissions by the SAME rule My
 * Submissions uses: the email typed on the form must equal the login email
 * (case and spaces ignored). Never by name, so one person's details can
 * never be offered to someone else with a similar name.
 *
 * - Name, email: the latest earlier submission's name, else the account name;
 *   the email is always the login email.
 * - Department, branch, recommending authority: the latest earlier
 *   submission's, each only if still valid (branch is still in the branch
 *   list, authority is still active). Anything stale is left empty for the
 *   person to choose, exactly as an empty form would.
 *
 * Read-only, and the form still lets the person change every field. Returns
 * undefined (an ordinary empty form) when not signed in or if the lookup
 * fails, so it can never stop the form from opening. */
export async function loadSubmitterPrefill(): Promise<SubmitterPrefill | undefined> {
  try {
    const session = await getAdminSession();
    if (!session) return undefined;

    const [account] = await db
      .select({ fullName: adminUsers.fullName, email: adminUsers.email })
      .from(adminUsers)
      .where(eq(adminUsers.id, session.adminUserId))
      .limit(1);
    const email = account?.email?.trim();
    if (!account || !email) return undefined;

    const [last] = await db
      .select({
        name: paymentAdvices.submittedByName,
        department: paymentAdvices.submittedByDepartment,
        branch: paymentAdvices.branch,
        authorityId: paymentAdvices.recommendingAuthorityId,
        authorityActive: recommendingAuthorities.isActive,
      })
      .from(paymentAdvices)
      .leftJoin(recommendingAuthorities, eq(paymentAdvices.recommendingAuthorityId, recommendingAuthorities.id))
      .where(sql`lower(trim(${paymentAdvices.submittedByEmail})) = ${email.toLowerCase()}`)
      .orderBy(desc(paymentAdvices.submittedAt))
      .limit(1);

    const prefill: SubmitterPrefill = {
      submittedByName: (last?.name?.trim() || account.fullName.trim()),
      submittedByEmail: email,
    };
    const department = last?.department?.trim();
    if (department) prefill.submittedByDepartment = department;
    const branch = BRANCH_OPTIONS.find((option) => option === last?.branch);
    if (branch) prefill.branch = branch;
    if (last?.authorityId && last.authorityActive) prefill.recommendingAuthorityId = last.authorityId;
    return prefill;
  } catch (error) {
    console.warn("[Payment Desk] submitter prefill unavailable; rendering an empty form", error);
    return undefined;
  }
}
