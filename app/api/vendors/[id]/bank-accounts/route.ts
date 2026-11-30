import { NextRequest, NextResponse } from "next/server";
import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { paymentAdvices, vendorBankAccounts } from "@/lib/db/schema";
import { isBankAccountVisibleToEmail } from "@/lib/advice/vendor-bank-accounts";

export const runtime = "nodejs";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Public endpoint: once a vendor is selected on the public form, this
// drives the zero/one/multiple-accounts auto-fill logic — see
// components/form/VendorBankAccountFields.tsx. Ordered most-recently-used
// first so a multi-account list reads naturally.
//
// `restrictedToEmails` filtering happens HERE, before anything is sent to
// the browser — never fetch every account and hide restricted ones on the
// client. Regular submitters aren't logged in, so the only identity signal
// available is the "Your Email" they typed, passed as `?email=`. A row
// with a non-empty `restrictedToEmails` is dropped entirely (case-
// insensitively) unless the caller's email is in that list; the caller
// sees exactly the same shape (a possibly-empty accounts array) as a
// vendor with no bank-account history at all, with nothing hinting a
// restricted record was excluded.
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ accounts: [] });
  }

  const email = (req.nextUrl.searchParams.get("email") ?? "").trim().toLowerCase();

  const results = await db
    .select({
      id: vendorBankAccounts.id,
      bankAccountNo: vendorBankAccounts.bankAccountNo,
      bankIfsc: vendorBankAccounts.bankIfsc,
      beneficiaryName: vendorBankAccounts.beneficiaryName,
      lastUsedAt: vendorBankAccounts.lastUsedAt,
      restrictedToEmails: vendorBankAccounts.restrictedToEmails,
    })
    .from(vendorBankAccounts)
    .where(eq(vendorBankAccounts.vendorId, id))
    .orderBy(desc(vendorBankAccounts.lastUsedAt));

  const visible = results
    .filter((row) => isBankAccountVisibleToEmail(row.restrictedToEmails, email))
    .map((row) => ({
      id: row.id,
      bankAccountNo: row.bankAccountNo,
      bankIfsc: row.bankIfsc,
      beneficiaryName: row.beneficiaryName,
      lastUsedAt: row.lastUsedAt,
    }));

  // `vendor_bank_accounts` predates bank-name storage. Recover the name from
  // the most recent Payment Advice for each visible account tuple so it can
  // travel with the existing account/IFSC/beneficiary autofill.
  const bankNameHistory = visible.length
    ? await db
        .selectDistinctOn([paymentAdvices.bankAccountNo, paymentAdvices.bankIfsc], {
          bankAccountNo: paymentAdvices.bankAccountNo,
          bankIfsc: paymentAdvices.bankIfsc,
          bankName: paymentAdvices.bankName,
        })
        .from(paymentAdvices)
        .where(and(
          eq(paymentAdvices.vendorId, id),
          isNotNull(paymentAdvices.bankAccountNo),
          isNotNull(paymentAdvices.bankIfsc),
          isNotNull(paymentAdvices.bankName),
          inArray(paymentAdvices.bankAccountNo, [...new Set(visible.map((account) => account.bankAccountNo))]),
        ))
        .orderBy(
          asc(paymentAdvices.bankAccountNo),
          asc(paymentAdvices.bankIfsc),
          desc(paymentAdvices.submittedAt),
        )
    : [];
  const bankNamesByAccount = new Map<string, string>();
  for (const history of bankNameHistory) {
    if (!history.bankAccountNo || !history.bankIfsc || !history.bankName) continue;
    const key = `${history.bankAccountNo.trim()}:${history.bankIfsc.trim().toUpperCase()}`;
    if (!bankNamesByAccount.has(key)) bankNamesByAccount.set(key, history.bankName);
  }

  return NextResponse.json({
    accounts: visible.map((account) => ({
      ...account,
      bankName: bankNamesByAccount.get(
        `${account.bankAccountNo.trim()}:${account.bankIfsc.trim().toUpperCase()}`,
      ) ?? null,
    })),
  });
}
