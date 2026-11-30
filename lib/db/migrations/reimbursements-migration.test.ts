import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const sql = fs.readFileSync(path.join(process.cwd(), "lib/db/migrations/0034_reimbursements.sql"), "utf8");
const statements = sql.split("--> statement-breakpoint").map((statement) => statement.trim()).filter(Boolean);

describe("reimbursements migration (0034)", () => {
  it("is purely additive: one new table and its one foreign key, nothing existing is altered", () => {
    expect(statements).toHaveLength(2);
    expect(statements[0]).toMatch(/^CREATE TABLE "reimbursements"/);
    // The only ALTER adds a constraint to the NEW table: payment_advices itself never changes shape.
    expect(statements[1]).toMatch(/^ALTER TABLE "reimbursements" ADD CONSTRAINT/);
    expect(statements[1]).toContain('FOREIGN KEY ("payment_advice_id") REFERENCES "public"."payment_advices"("id")');
    expect(sql).not.toMatch(/\b(DROP|INSERT INTO|GRANT|RENAME)\b/i);
    for (const statement of statements) expect(statement).not.toMatch(/^(UPDATE|DELETE|INSERT|DROP)/i);
    expect(sql).not.toMatch(/ALTER TABLE "(payment_advices|cash_voucher_items|audit_log)"/);
  });

  it("holds at most one marker per payment advice, which goes away with it", () => {
    expect(statements[0]).toContain('"payment_advice_id" uuid PRIMARY KEY NOT NULL');
    expect(statements[0]).toContain('"created_at" timestamp with time zone DEFAULT now() NOT NULL');
    expect(statements[1]).toContain("ON DELETE cascade");
  });

  it("is registered in the migration journal right after 0033", () => {
    const journal = JSON.parse(fs.readFileSync(path.join(process.cwd(), "lib/db/migrations/meta/_journal.json"), "utf8"));
    const tags = journal.entries.map((entry: { tag: string }) => entry.tag);
    const at = tags.indexOf("0034_reimbursements");
    expect(at).toBeGreaterThan(0);
    expect(tags[at - 1]).toBe("0033_refund_review_reject");
  });
});
