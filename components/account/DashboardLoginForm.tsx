"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Input } from "@/components/ui/Input";
import { newTabSignInHref, requestEmbeddedStorageAccess, sessionWasKept } from "@/lib/app-hub-signin";

export function DashboardLoginForm({
  title,
  description,
  endpoint,
  fieldPrefix,
  footerLink,
  redirectTo = "/authority",
  embedded = false,
  initialEmail = "",
}: {
  title: string;
  description: string;
  endpoint: string;
  fieldPrefix: string;
  /** Optional cross-link to a related login — e.g. Team Dashboard login
   * points here to Cash Receipt login, since one account can now use
   * either door. Omitted on Authority login, which has no such pair. */
  footerLink?: { href: string; label: string; lead: string };
  /** Where a successful sign-in lands. Every dashboard login keeps the
   * original /authority; the Payment Desk login returns to the desk. */
  redirectTo?: string;
  /** Opened inside the MCCIA App Hub: the sign-in is remembered there. */
  embedded?: boolean;
  /** The App Hub passes the person's email (same in both apps). */
  initialEmail?: string;
}) {
  const router = useRouter();
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Inside the App Hub only: the browser threw the sign-in cookie away
  // (Safari does by default), so offer a new tab instead of looping back here.
  const [cookieBlocked, setCookieBlocked] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      // Asked straight from the Sign in click, as browsers require. Chrome
      // already allows the cookie, so it answers at once with no prompt.
      if (embedded) await requestEmbeddedStorageAccess(document);
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(embedded ? { email, password, embedded: true } : { email, password }),
      });
      const data = await response.json();
      if (!response.ok) return setError(data.error ?? "Could not sign in.");
      if (embedded && !(await sessionWasKept(() => fetch("/api/session", { cache: "no-store" })))) {
        setCookieBlocked(true);
        return;
      }
      router.push(redirectTo);
      router.refresh();
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col items-center justify-center gap-8 px-6 py-16">
      <div className="flex flex-col items-center gap-3 text-center">
        <Image src="/mccia-logo.png" alt="MCCIA logo" width={1085} height={258} className="h-10 w-auto" />
        <h1 className="font-heading text-2xl text-[#0b1f3a]">{title}</h1>
        <p className="text-sm text-gray-600">{description}</p>
      </div>
      {cookieBlocked ? (
        <div role="alert" className="flex w-full flex-col gap-4 rounded-md border border-amber-300 bg-amber-50 px-4 py-4 text-sm text-amber-900">
          <p className="font-medium">Your password is correct, but this browser did not keep the sign-in inside the App Hub.</p>
          <p>Safari blocks this by default. Open Payment Desk in a new tab and sign in there. After that, signing in here inside the App Hub usually works too.</p>
          <a href={newTabSignInHref(redirectTo)} target="_blank" rel="noopener noreferrer" className="rounded-md bg-[#0b1f3a] px-6 py-2.5 text-center font-medium text-white">Open Payment Desk in a new tab</a>
          <button type="button" onClick={() => { setCookieBlocked(false); setPassword(""); }} className="text-sm text-[#0b1f3a] underline">Try signing in here again</button>
        </div>
      ) : null}
      <form onSubmit={submit} className={`flex w-full flex-col gap-4 ${cookieBlocked ? "hidden" : ""}`}>
        {error ? <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div> : null}
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${fieldPrefix}-email`} className="text-sm font-medium text-[#0b1f3a]">Email</label>
          <Input id={`${fieldPrefix}-email`} type="email" required autoFocus={!initialEmail} autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${fieldPrefix}-password`} className="text-sm font-medium text-[#0b1f3a]">Password</label>
          <Input id={`${fieldPrefix}-password`} type={showPassword ? "text" : "password"} required autoFocus={Boolean(initialEmail)} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <label className="mt-1 flex cursor-pointer items-center gap-2 text-xs font-normal text-gray-600">
            <input type="checkbox" checked={showPassword} onChange={(e) => setShowPassword(e.target.checked)} className="h-4 w-4 accent-[#0b1f3a]" />
            Show password
          </label>
        </div>
        <button disabled={submitting} className="rounded-md bg-[#0b1f3a] px-6 py-2.5 font-medium text-white disabled:opacity-50">
          {submitting ? "Signing in…" : "Sign in"}
        </button>
        {footerLink ? (
          <p className="text-center text-sm text-gray-600">
            {footerLink.lead} <Link href={footerLink.href} className="text-[#0b1f3a] underline">{footerLink.label}</Link>
          </p>
        ) : null}
      </form>
    </main>
  );
}
