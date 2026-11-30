import { notFound } from "next/navigation";
import { and, count, desc, inArray, sum } from "drizzle-orm";
import { db } from "@/lib/db";
import { paymentAdvices, reimbursements } from "@/lib/db/schema";
import { ReimbursementsView, TABS, type ReimbursementRow } from "@/components/admin/ReimbursementsView";
import { getAdminSession } from "@/lib/admin-session";
import { defaultPaymentModeForRoles } from "@/lib/admin/role-scope";
import {
  ADMIN_LIST_PAGE_SIZE,
  AdminTab,
  buildAdviceWhere,
  buildTabCondition,
  isAdminTab,
  parseAdviceFilterParams,
  searchParamsRecordToURLSearchParams,
} from "@/lib/admin/filters";
import { reimbursementEnabled } from "@/lib/reimbursement";

type SearchParamsRecord = Record<string, string | string[] | undefined>;

export const dynamic = "force-dynamic";

/** Every Reimbursement for Finance, in the same stage tabs as Submissions. A
 * reimbursement is an ordinary payment advice row (Cash behaves like a Cash
 * Payment Voucher, Online like a NEFT Payment Advice), so all actions
 * (recommend, receive, verify, pay, send back, reject) stay on the existing
 * detail page, which each row opens. This page only lists them. It exists
 * only while Reimbursement is switched on (the table comes from migration
 * 0034). Like Submissions, the default Mode follows the signed-in role: Cash
 * admins start on Cash, Payment Advice admins on Online; anyone can switch. */
export default async function ReimbursementsPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  if (!reimbursementEnabled()) notFound();
  const sp = await searchParams;
  const session = await getAdminSession();

  const filterParams = parseAdviceFilterParams(searchParamsRecordToURLSearchParams(sp));
  if (sp.paymentMode === undefined && session) filterParams.paymentMode = defaultPaymentModeForRoles(session.roles);

  const tabParam = Array.isArray(sp.tab) ? sp.tab[0] : sp.tab;
  const tab: AdminTab = isAdminTab(tabParam) && TABS.some((item) => item.tab === tabParam) ? tabParam : "all";
  const pageParam = Array.isArray(sp.page) ? sp.page[0] : sp.page;
  const page = Math.max(1, Number(pageParam) || 1);

  const isReimbursement = inArray(paymentAdvices.id, db.select({ id: reimbursements.paymentAdviceId }).from(reimbursements));
  const baseWhere = and(isReimbursement, buildAdviceWhere(filterParams));
  const where = and(baseWhere, buildTabCondition(tab));

  let loaded: { rows: ReimbursementRow[]; totals: { count: number; sum: string | null } | undefined; tabCounts: number[] } | null = null;
  try {
    const [rows, totals, ...tabCounts] = await Promise.all([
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
        .where(where)
        .orderBy(desc(paymentAdvices.submittedAt))
        .limit(ADMIN_LIST_PAGE_SIZE)
        .offset((page - 1) * ADMIN_LIST_PAGE_SIZE),
      db.select({ count: count(), sum: sum(paymentAdvices.amount) }).from(paymentAdvices).where(where),
      ...TABS.filter((item) => item.tab !== "all").map((item) =>
        db.select({ count: count() }).from(paymentAdvices).where(and(baseWhere, buildTabCondition(item.tab))),
      ),
    ]);
    loaded = { rows, totals: totals[0], tabCounts: tabCounts.map((result) => result[0]?.count ?? 0) };
  } catch (error) {
    console.warn("[Payment Desk] reimbursements list unavailable", error);
  }

  if (!loaded) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="font-heading text-3xl text-[#0b1f3a]">Reimbursements</h1>
        <p className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Reimbursements could not be loaded. The database update for Reimbursement (migration 0034) may not have been applied yet.
        </p>
      </div>
    );
  }

  return (
    <ReimbursementsView
      sp={sp}
      tab={tab}
      page={page}
      filterParams={filterParams}
      rows={loaded.rows}
      totalCount={loaded.totals?.count ?? 0}
      totalAmount={Number(loaded.totals?.sum ?? 0)}
      tabCounts={loaded.tabCounts}
    />
  );
}
