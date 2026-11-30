import Link from "next/link";
import { StageBadge } from "@/components/admin/StageBadge";
import { AdminTab, ADMIN_LIST_PAGE_SIZE, searchParamsRecordToURLSearchParams, type AdviceFilterParams } from "@/lib/admin/filters";
import { displayNoFor } from "@/lib/advice/document-identity";
import { pipelineStageFor } from "@/lib/advice/pipeline-stage";
import { STAGE_FOR_TAB, STAGE_STYLE } from "@/lib/advice/stage-style";
import { sentBackStatus } from "@/lib/advice/send-back-status";
import { formatDateOnly } from "@/lib/date-time";
import type { PaymentMode } from "@/lib/validation/payment-advice";
import { REIMBURSEMENT_NAME, REIMBURSEMENTS_NAME } from "@/lib/reimbursement-name";

type SearchParamsRecord = Record<string, string | string[] | undefined>;

export type ReimbursementRow = {
  id: string; serialNo: string; cashVoucherNo: string | null; formDate: string; amount: string; paymentMode: string;
  submittedByName: string; submittedByEmail: string; submittedByDepartment: string; branch: string | null;
  status: string; sentBackAt: Date | null; editTokenExpiresAt: Date | null;
  authorityApprovedAt: Date | null; financeReceivedAt: Date | null; verifiedAt: Date | null; paymentDoneAt: Date | null; totalPaid: string;
};

/** The stage tabs of Submissions that a reimbursement can be in (it is never
 * an Advance, so there is no Advance Payment tab). Same stages, same colours,
 * same counting rules: they come straight from lib/admin/filters. */
export const TABS: { tab: AdminTab; label: string }[] = [
  { tab: "waiting_authority", label: "Waiting on Authority" },
  { tab: "awaiting_finance", label: "Awaiting Finance Review" },
  { tab: "received_in_process", label: "Received & In Process" },
  { tab: "verified_ready_payment", label: "Verified - Ready for Payment" },
  { tab: "partial_payment_done", label: "Partial Payment Done" },
  { tab: "fully_payment_settled", label: "Fully Payment Settled" },
  { tab: "payment_done", label: "Payment Done (Cash)" },
  { tab: "sent_back", label: "Sent Back" },
  { tab: "rejected", label: "Rejected" },
  { tab: "all", label: "All" },
];

const MODE_LABEL: Record<string, string> = { CASH: "Cash", NEFT: "Online" };

function formatAmount(value: string | number) {
  return Number(value).toLocaleString("en-IN", { minimumFractionDigits: 2 });
}

function queryString(base: SearchParamsRecord, updates: Record<string, string | undefined>) {
  const params = searchParamsRecordToURLSearchParams(base);
  for (const [key, value] of Object.entries(updates)) {
    if (value === undefined || value === "") params.delete(key);
    else params.set(key, value);
  }
  return `?${params.toString()}`;
}

/** The Reimbursements list itself: data in, markup out, so the page (which
 * loads the data) and its tests share one view. */
export function ReimbursementsView({ sp, tab, page, filterParams, rows, totalCount, totalAmount, tabCounts }: {
  sp: SearchParamsRecord;
  tab: AdminTab;
  page: number;
  filterParams: AdviceFilterParams;
  rows: ReimbursementRow[];
  totalCount: number;
  totalAmount: number;
  /** One count per stage tab, in TABS order without "all". */
  tabCounts: number[];
}) {
  const totalPages = Math.max(1, Math.ceil(totalCount / ADMIN_LIST_PAGE_SIZE));
  const countByTab = new Map(TABS.filter((item) => item.tab !== "all").map((item, index) => [item.tab, tabCounts[index]]));

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="font-heading text-3xl text-[#0b1f3a]">{REIMBURSEMENTS_NAME}</h1>
        <p className="mt-1 text-sm text-gray-600">
          {totalCount} matching · ₹ {formatAmount(totalAmount)} total. Open a reimbursement to review it and take action, exactly as in Submissions.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {TABS.map((item) => {
          const style = item.tab === "all" ? null : STAGE_STYLE[STAGE_FOR_TAB[item.tab as Exclude<AdminTab, "all">]];
          const active = item.tab === tab;
          const classes = active
            ? style ? style.tabActive : "border-[#0b1f3a] bg-[#0b1f3a] text-white"
            : style ? style.tabInactive : "border-gray-300 bg-white text-gray-600 hover:border-[#0b1f3a] hover:text-[#0b1f3a]";
          const tabCount = countByTab.get(item.tab);
          return (
            <Link key={item.tab} href={queryString(sp, { tab: item.tab, page: undefined })} className={`rounded-md border px-4 py-2 text-sm font-medium ${classes}`}>
              {item.label}{tabCount === undefined ? "" : ` (${tabCount})`}
            </Link>
          );
        })}
      </div>

      <form method="get" action="/admin/reimbursements" className="grid grid-cols-2 gap-4 rounded-md border border-gray-200 p-4 sm:grid-cols-4 lg:grid-cols-6">
        <input type="hidden" name="tab" value={tab} />
        <FilterField label="From (Form Date)">
          <input type="date" name="dateFrom" defaultValue={filterParams.dateFrom ?? ""} className="admin-filter-input" />
        </FilterField>
        <FilterField label="To (Form Date)">
          <input type="date" name="dateTo" defaultValue={filterParams.dateTo ?? ""} className="admin-filter-input" />
        </FilterField>
        <FilterField label="Department">
          <input type="text" name="department" defaultValue={filterParams.department ?? ""} className="admin-filter-input" />
        </FilterField>
        <FilterField label="Payment Mode">
          <select name="paymentMode" defaultValue={filterParams.paymentMode ?? ""} className="admin-filter-input">
            <option value="">All</option>
            <option value="CASH">Cash</option>
            <option value="NEFT">Online</option>
          </select>
        </FilterField>
        <FilterField label="Search">
          <input type="text" name="q" defaultValue={filterParams.q ?? ""} className="admin-filter-input" />
        </FilterField>
        <div className="flex items-end gap-2">
          <button type="submit" className="rounded-md bg-[#0b1f3a] px-4 py-2 text-sm font-medium text-white hover:bg-[#0b1f3a]/90">Apply</button>
          <Link href="/admin/reimbursements?paymentMode=" className="rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-600 hover:bg-gray-50">Clear</Link>
        </div>
      </form>

      <ReimbursementsTable rows={rows} tab={tab} />

      <div className="flex items-center justify-between text-sm text-gray-600">
        <span>Page {page} of {totalPages}</span>
        <div className="flex gap-2">
          <Link aria-disabled={page <= 1} href={queryString(sp, { page: String(Math.max(1, page - 1)) })} className={`rounded-md border border-gray-300 px-3 py-1.5 ${page <= 1 ? "pointer-events-none opacity-40" : "hover:bg-gray-50"}`}>Previous</Link>
          <Link aria-disabled={page >= totalPages} href={queryString(sp, { page: String(Math.min(totalPages, page + 1)) })} className={`rounded-md border border-gray-300 px-3 py-1.5 ${page >= totalPages ? "pointer-events-none opacity-40" : "hover:bg-gray-50"}`}>Next</Link>
        </div>
      </div>
    </div>
  );
}

/** The reimbursements table: shared by the Reimbursements tab and the
 * Finance dashboard section. */
export function ReimbursementsTable({ rows, tab = "all" }: { rows: ReimbursementRow[]; tab?: AdminTab }) {
  return (
  <div className="overflow-x-auto rounded-md border border-gray-200">
    <table className="w-full text-left text-sm">
      <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
        <tr>
          <th className="px-4 py-3">Reference No.</th>
          <th className="px-4 py-3">Form Date</th>
          <th className="px-4 py-3">Submitted By</th>
          <th className="px-4 py-3">Department / Branch</th>
          <th className="px-4 py-3">Mode</th>
          <th className="px-4 py-3 text-right">Amount</th>
          <th className="px-4 py-3">Status</th>
          <th className="px-4 py-3">Actions</th>
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? (
          <tr><td colSpan={8} className="px-4 py-8 text-center text-gray-500">No reimbursements match these filters.</td></tr>
        ) : rows.map((row) => {
          const sendBack = sentBackStatus(row.sentBackAt, row.editTokenExpiresAt);
          return (
            <tr key={row.id} className={`border-b border-gray-100 last:border-0 hover:bg-gray-50 ${tab === "sent_back" && sendBack?.isExpired ? "bg-red-50/70" : tab === "sent_back" && sendBack?.isStale ? "bg-amber-50/70" : ""}`}>
              <td className="whitespace-nowrap px-4 py-3 font-medium text-[#0b1f3a]">
                {displayNoFor(row.paymentMode as PaymentMode, row.serialNo, row.cashVoucherNo)}
                <span className="mt-1 flex w-fit rounded-full bg-fuchsia-50 px-2 py-0.5 text-[11px] font-normal text-fuchsia-800">{REIMBURSEMENT_NAME}</span>
              </td>
              <td className="whitespace-nowrap px-4 py-3">{formatDateOnly(row.formDate)}</td>
              <td className="px-4 py-3"><div>{row.submittedByName}</div><div className="text-xs text-gray-500">{row.submittedByEmail}</div></td>
              <td className="px-4 py-3"><div>{row.submittedByDepartment}</div><div className="text-xs text-gray-500">{row.branch ?? ""}</div></td>
              <td className="whitespace-nowrap px-4 py-3">{MODE_LABEL[row.paymentMode] ?? row.paymentMode}</td>
              <td className="whitespace-nowrap px-4 py-3 text-right">₹ {formatAmount(row.amount)}</td>
              <td className="px-4 py-3">
                <StageBadge
                  stage={pipelineStageFor({
                    status: row.status,
                    approvedAt: row.authorityApprovedAt,
                    financeReceivedAt: row.financeReceivedAt,
                    verifiedAt: row.verifiedAt,
                    paymentDoneAt: row.paymentDoneAt,
                    paymentMode: row.paymentMode,
                    totalPaid: row.totalPaid,
                    isAdvance: false,
                  })}
                />
              </td>
              <td className="whitespace-nowrap px-4 py-3">
                <Link href={`/admin/advice/${row.id}`} className="font-medium text-[#0b1f3a] hover:underline">Open</Link>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
  );
}

function FilterField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-xs font-medium text-gray-600">
      {label}
      {children}
    </label>
  );
}
