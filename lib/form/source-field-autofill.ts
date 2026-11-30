export type FieldAutoFillAction = { type: "fill"; value: string } | { type: "clear" } | { type: "none" };

/** Shared "replace our own stale autofill, preserve manual edits" rule.
 * Used for Advance Payment payee fields and submitter department/branch. */
export function resolveSourceFieldAutoFill(
  sourceValue: string,
  currentValue: string,
  lastAutoFilledValue: string | null,
): FieldAutoFillAction {
  const isEmpty = currentValue === "";
  const isOurOwnStaleFill = !isEmpty && currentValue === lastAutoFilledValue;

  if (!isEmpty && !isOurOwnStaleFill) {
    // A manual edit, or a value already on the form for a reason of its own
    // (e.g. an /edit/[token] resubmit prefill) - never touch it.
    return { type: "none" };
  }

  if (sourceValue) return { type: "fill", value: sourceValue };
  // The source field is empty: clear a stale auto-fill from before, but do
  // nothing to a target that is already empty.
  return isOurOwnStaleFill ? { type: "clear" } : { type: "none" };
}
