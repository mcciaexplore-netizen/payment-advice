/** Signing in to the Payment Desk while it is shown inside the MCCIA App Hub.
 *
 * Inside the App Hub the sign-in cookie is a cross-site cookie (see
 * setSessionCookie in lib/app-hub.ts). Safari blocks those in embedded pages
 * by default ("Prevent cross-site tracking"), so the sign-in succeeded on the
 * server but the next page saw no session and sent the person back to the
 * sign-in page, again and again. These helpers (1) ask the browser for
 * permission to keep the sign-in, from inside the Sign in click, and (2) check
 * afterwards whether the session really stuck, so the page can offer a new
 * tab instead of looping. Outside the App Hub none of this runs. */

/** The two Storage Access API calls this needs (Safari, Firefox, Chrome). */
export type StorageAccessDocument = {
  hasStorageAccess?: () => Promise<boolean>;
  requestStorageAccess?: () => Promise<void>;
};

export type StorageAccessResult = "granted" | "denied" | "unsupported";

/** Asks for access to the sign-in cookie inside the App Hub. Must be called
 * straight from the Sign in click (browsers only allow the request during a
 * user action). Browsers that already allow the cookie (Chrome by default)
 * answer "granted" without any prompt; a browser without the API answers
 * "unsupported" and the sign-in simply goes ahead. Never throws. */
export async function requestEmbeddedStorageAccess(doc: StorageAccessDocument): Promise<StorageAccessResult> {
  if (typeof doc.hasStorageAccess !== "function" || typeof doc.requestStorageAccess !== "function") return "unsupported";
  try {
    if (await doc.hasStorageAccess()) return "granted";
    await doc.requestStorageAccess();
    return "granted";
  } catch {
    return "denied";
  }
}

/** Whether the browser kept the session the sign-in just set, asked of the
 * existing /api/session endpoint (which reads the same cookie the pages do).
 * A network error counts as kept, so a flaky connection never shows the
 * "blocked" message to someone whose sign-in worked. */
export async function sessionWasKept(fetchSession: () => Promise<Response>): Promise<boolean> {
  try {
    const response = await fetchSession();
    if (!response.ok) return true;
    const data = (await response.json()) as { signedIn?: unknown };
    return data.signedIn !== false;
  } catch {
    return true;
  }
}

/** Where the "Open Payment Desk in a new tab" button goes: the normal sign-in
 * page (outside the App Hub, so a first-party cookie that Safari keeps), then
 * on to the page the person was heading for. */
export function newTabSignInHref(redirectTo: string): string {
  return redirectTo && redirectTo !== "/" ? `/login?next=${encodeURIComponent(redirectTo)}` : "/login";
}
