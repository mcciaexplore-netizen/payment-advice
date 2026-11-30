import { inArray } from "drizzle-orm";
import { db } from "@/lib/db";
import { paymentAdvices, reimbursements } from "@/lib/db/schema";

/** Feature flag for Reimbursement. Saving one needs the reimbursements table
 * (migration 0034), which the owner applies, so saving is off everywhere
 * until REIMBURSEMENT_ENABLED=true. That includes local development: dev and
 * prod share one database, so a local submit would be a production write.
 * Outside production the form stays reachable as a database-free preview. */
export function reimbursementEnabled(): boolean {
  return process.env.REIMBURSEMENT_ENABLED === "true";
}

/** Whether the home card and /reimbursement page are shown: always in local
 * development (preview only while the flag is off), only with the flag in
 * production. */
export function reimbursementEntryVisible(): boolean {
  return process.env.NODE_ENV !== "production" || reimbursementEnabled();
}

/** SQL condition: this payment advice row came from the Reimbursement form.
 * Only build it while the switch is on (it reads the reimbursements table). */
export function isReimbursementCondition() {
  return inArray(paymentAdvices.id, db.select({ id: reimbursements.paymentAdviceId }).from(reimbursements));
}

/** Which of these payment advice ids came from the Reimbursement form. With the
 * flag off the table is never read (it may not exist yet), and a failed read
 * only drops the label, never the page. */
export async function reimbursementIdsAmong(adviceIds: string[]): Promise<Set<string>> {
  if (!reimbursementEnabled() || adviceIds.length === 0) return new Set();
  try {
    const rows = await db
      .select({ id: reimbursements.paymentAdviceId })
      .from(reimbursements)
      .where(inArray(reimbursements.paymentAdviceId, adviceIds));
    return new Set(rows.map((row) => row.id));
  } catch (error) {
    console.warn("[Payment Desk] reimbursement lookup unavailable", error);
    return new Set();
  }
}
