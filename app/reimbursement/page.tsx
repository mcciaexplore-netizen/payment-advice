import type { Metadata } from "next";
import { PublicSubmissionPage } from "@/components/public/PublicSubmissionPage";
import { REIMBURSEMENT_NAME } from "@/lib/reimbursement-name";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: REIMBURSEMENT_NAME };
export default function Page() { return <PublicSubmissionPage type="reimbursement" />; }
