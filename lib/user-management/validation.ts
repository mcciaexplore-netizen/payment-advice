import { z } from "zod";
import { ADMIN_ROLES } from "@/lib/auth";
import { BRANCH_CHOICES, ROLE_OPTIONS } from "./types";

/** bcrypt only uses the first 72 bytes, so a longer password would be silently cut. */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN, `The password must be at least ${PASSWORD_MIN} characters.`)
  .max(PASSWORD_MAX, `The password can be at most ${PASSWORD_MAX} characters.`);

const grantSchema = z.object({
  role: z.enum(ADMIN_ROLES),
  recommendingAuthorityId: z.string().uuid().nullish(),
  scopeValue: z.string().trim().max(100).nullish(),
});

const emailSchema = z.string().trim().toLowerCase().max(254).email("Enter a valid email address.");
const nameSchema = z.string().trim().min(2, "Enter the person's name.").max(100, "That name is too long.");

/** The access list: at least one grant, each role at most once, and every
 * grant carrying exactly what its role needs (an authority, a branch, a
 * department) and nothing else, matching the database's own scope rule. */
const grantsSchema = z.array(grantSchema).min(1, "Choose at least one access type.").superRefine((grants, ctx) => {
  const seen = new Set<string>();
  grants.forEach((grant, index) => {
    if (seen.has(grant.role)) ctx.addIssue({ code: "custom", path: [index], message: "Each access type can only be given once." });
    seen.add(grant.role);
    const needs = ROLE_OPTIONS.find((option) => option.role === grant.role)?.needs ?? null;
    if (needs === "authority" && !grant.recommendingAuthorityId) ctx.addIssue({ code: "custom", path: [index], message: "Choose the recommending authority." });
    if (needs !== "authority" && grant.recommendingAuthorityId) ctx.addIssue({ code: "custom", path: [index], message: "An authority only applies to the Recommending Authority access." });
    if (needs === "branch" && !BRANCH_CHOICES.includes(grant.scopeValue ?? "")) ctx.addIssue({ code: "custom", path: [index], message: "Choose a branch." });
    // A department is whatever exact value submissions carry, so existing
    // accounts with an older value stay editable; it only has to be present.
    if (needs === "department" && !grant.scopeValue) ctx.addIssue({ code: "custom", path: [index], message: "Choose a department." });
    if ((needs === null || needs === "authority") && grant.scopeValue) ctx.addIssue({ code: "custom", path: [index], message: "This access type has no branch or department." });
  });
});

export const createUserSchema = z.object({
  fullName: nameSchema,
  email: emailSchema,
  password: passwordSchema,
  grants: grantsSchema,
});

export const updateUserSchema = z.object({
  fullName: nameSchema.optional(),
  email: emailSchema.optional(),
  isActive: z.boolean().optional(),
  grants: grantsSchema.optional(),
});

export const resetPasswordSchema = z.object({ password: passwordSchema });

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type GrantInput = z.infer<typeof grantSchema>;
