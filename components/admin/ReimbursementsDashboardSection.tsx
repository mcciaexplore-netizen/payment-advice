import Link from "next/link";
import { and, count, desc, eq, sum } from "drizzle-orm";
import { db } from "@/lib/db";
import { paymentAdvices } from "@/lib/db/schema";
import { PipelineSummary, PIPELINE_SUMMARY_STAGES, type PipelineSummaryMetric } from "@/components/admin/PipelineSummary";
import { ReimbursementsTable, type ReimbursementRow } from "@/components/admin/ReimbursementsView";
import { buildTabCondition } from "@/lib/admin/filters";
import { isReimbursementCondition, reimbursementEnabled } from "@/lib/reimbursement";
import type { PaymentMode } from "@/lib/validation/payment-advice";
import { REIMBURSEMENTS_NAME } from "@/lib/reimbursement-name";

/** A reimbursement is never an Advance, so that stage has no card here. */
const STAGES = PIPELINE_SUMMARY_STAGES.filter((stage) => stage.tab !== "advance_payment");
const LATEST = 5;

/** What the section shows: data in, markup out, so the dashboard and its
 * preview share one view. */
export function ReimbursementsDashboardView({ metrics, rows, roleMode }: { metrics: PipelineSummaryMetric[]; rows: ReimbursementRow[]; roleMode?: PaymentMode }) {
  const total = metrics.reduce((sum, metric) => sum + metric.count, 0);
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-xl text-[#0b1f3a]">{REIMBURSEMENTS_NAME}</h2>
          <p className="text-xs text-gray-500">Expense reimbursements for staff, Cash and Online. Same stages as Submissions.</p>
        </div>
        <Link href={`/admin/reimbursements${roleMode ? `?paymentMode=${roleMode}` : ""}`} className="text-sm font-medium text-[#0b1f3a] underline hover:no-underline">
          View all
        </Link>
      </div>
      <PipelineSummary
        title={null}
        stages={STAGES}
        metrics={metrics}
        hrefFor={(tab) => `/admin/reimbursements?tab=${tab}${roleMode ? `&paymentMode=${roleMode}` : ""}`}
      />
      {total === 0 ? (
        <p className="rounded-md border border-gray-200 px-4 py-6 text-center text-sm text-gray-500">No reimbursements yet.</p>
      ) : (
        <>
          <h3 className="text-sm font-medium text-[#0b1f3a]">Latest {Math.min(LATEST, rows.length)}</h3>
          <ReimbursementsTable rows={rows} />
        </>
      )}
    </section>
  );
}

/** The Reimbursements section of the Finance dashboard, shown only while
 * Reimbursement is switched on. Scoped like the rest of the dashboard (a Cash
 * admin sees Cash, a Payment Advice admin Online). If the reimbursements table
 * is not there yet, the section is simply left out: it never breaks the page. */
export async function ReimbursementsDashboardSection({ roleMode }: { roleMode?: PaymentMode }) {
  if (!reimbursementEnabled()) return null;
  let data: { metrics: PipelineSummaryMetric[]; rows: ReimbursementRow[] } | null = null;
  try {
    const scope = and(isReimbursementCondition(), roleMode ? eq(paymentAdvices.paymentMode, roleMode) : undefined);
    const [metrics, rows] = await Promise.all([
      Promise.all(STAGES.map(async ({ tab }) => {
        const [result] = await db.select({ count: count(), sum: sum(paymentAdvices.amount) }).from(paymentAdvices).where(and(scope, buildTabCondition(tab)));
        return { tab, count: result?.count ?? 0, sum: Number(result?.sum ?? 0) };
      })),
      db
        .select({
          id: paymentAdvices.id,
          serialNo: paymentAdvices.serialNo,
          cashVoucherNo: paymentAdvices.cashVoucherNo,
          formDate: paymentAdvices.formDate,
          amount: paymentAdvices.amount,
          paymentMode: paymentAdvices.paymentMode,
          submittedByName: paymentAdvices.submittedByName,
          submittedByEmail: paymentAdvices.submittedByEmail,
          submittedByDepartment: paymentAdvices.submittedByDepartment,
          branch: paymentAdvices.branch,
          status: paymentAdvices.status,
          sentBackAt: paymentAdvices.sentBackAt,
          editTokenExpiresAt: paymentAdvices.editTokenExpiresAt,
          authorityApprovedAt: paymentAdvices.authorityApprovedAt,
          financeReceivedAt: paymentAdvices.financeReceivedAt,
          verifiedAt: paymentAdvices.verifiedAt,
          paymentDoneAt: paymentAdvices.paymentDoneAt,
          totalPaid: paymentAdvices.totalPaid,
        })
        .from(paymentAdvices)
        .where(scope)
        .orderBy(desc(paymentAdvices.submittedAt))
        .limit(LATEST),
    ]);
    data = { metrics, rows };
  } catch (error) {
    console.warn("[Payment Desk] reimbursements dashboard section unavailable", error);
  }
  return data ? <ReimbursementsDashboardView metrics={data.metrics} rows={data.rows} roleMode={roleMode} /> : null;
}
