"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";

import { ThemeToggle } from "@/components/ui/theme-toggle";
import { sendMagicLink, supabase, syncSession } from "@/lib/auth/client";
import { sanitizeNextPath } from "@/lib/auth/magic-link";
import { useSession } from "@/lib/auth/session-context";

import entryTheme from "@/styles/entry-theme.module.css";
import styles from "./welcome.module.css";

const callbackError = "We couldn't sign you in. Request a new link and try again.";

export default function WelcomePage() {
  const searchParams = useSearchParams();
  const { session, status: sessionStatus } = useSession();
  const [email, setEmail] = useState("");
  const [sentEmail, setSentEmail] = useState<string | null>(null);
  const [resendMessage, setResendMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [continuing, setContinuing] = useState(false);
  const [continueError, setContinueError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(
    searchParams.get("error") === "auth" ? callbackError : null,
  );
  const heading = useRef<HTMLHeadingElement>(null);
  const emailInput = useRef<HTMLInputElement>(null);
  const focusEmailOnReturn = useRef(false);
  const waitingForSession = sessionStatus === "initializing";
  const view = waitingForSession ? "loading" : session ? "signed-in" : sentEmail ? "sent" : "form";

  const notice = view === "signed-in" ? continueError : error;

  useEffect(() => {
    // Some links can still return directly to /welcome with session tokens in the fragment.
    const url = new URL(window.location.href);
    const params = new URLSearchParams(url.hash.slice(1));
    if (!params.has("access_token") && !params.has("refresh_token")) return;

    const accessToken = params.get("access_token");
    const refreshToken = params.get("refresh_token");
    url.hash = "";
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);

    if (!accessToken || !refreshToken) {
      setError(callbackError);
      return;
    }

    void supabase.auth
      .setSession({ access_token: accessToken, refresh_token: refreshToken })
      .then(({ error: sessionError }) => {
        if (sessionError) setError(callbackError);
      })
      .catch(() => setError(callbackError));
  }, []);

  useEffect(() => {
    if (view === "sent" || view === "signed-in") {
      heading.current?.focus();
    } else if (view === "form" && focusEmailOnReturn.current) {
      focusEmailOnReturn.current = false;
      emailInput.current?.focus();
    }
  }, [view]);

  async function requestLink(address: string) {
    if (!address || sending) return;

    setSending(true);
    setError(null);
    setResendMessage("");

    try {
      const nextPath = sanitizeNextPath(searchParams.get("next"));
      const result = await sendMagicLink(address, nextPath);
      if (result.ok) {
        if (sentEmail) setResendMessage("A new sign-in link was sent.");
        setSentEmail(address);
        return;
      }
      setError(result.error ?? "We couldn't send a sign-in link. Try again.");
      console.warn("Magic link request failed", { kind: result.kind, diagnostic: result.diagnostic });
    } catch {
      setError("We couldn't send a sign-in link. Try again.");
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void requestLink(email.trim());
  }

  function useDifferentEmail() {
    focusEmailOnReturn.current = true;
    setSentEmail(null);
    setResendMessage("");
    setError(null);
  }

  async function continueToAgui() {
    if (!session || continuing) return;

    setContinuing(true);
    setContinueError(null);
    try {
      await syncSession(session);
      const next = searchParams.get("next");
      if (next && /^\/access-invite\/[0-9a-f]{64}$/.test(next)) {
        window.location.replace(next);
        return;
      }
      await fetch("/api/identity/bootstrap", { method: "POST" }).catch(() => undefined);
      window.location.replace("/me");
    } catch {
      setContinueError("We couldn't open Agui. Try again.");
      setContinuing(false);
    }
  }

  return (
    <div className={`${entryTheme.surface} ${styles.screen}`}>
      <header className={styles.header}>
        <div className={entryTheme.brand}>
          <span className={entryTheme.brandMark} aria-hidden="true">A</span>
          <span>Agui</span>
        </div>
        <ThemeToggle className={styles.themeToggle} />
      </header>

      <main className={styles.main}>
        <section className={styles.card} aria-labelledby="welcome-title">
          {view === "loading" ? (
            <>
              <h1 id="welcome-title">Sign in to Agui</h1>
              <p role="status">Checking your session…</p>
            </>
          ) : view === "signed-in" ? (
            <>
              <h1 id="welcome-title" ref={heading} tabIndex={-1}>You&apos;re signed in</h1>
              {session?.user.email ? <p className={styles.address}>{session.user.email}</p> : null}
              <button type="button" className={styles.primary} disabled={continuing} onClick={continueToAgui}>
                {continuing ? "Opening Agui…" : "Continue to Agui"}
              </button>
            </>
          ) : sentEmail ? (
            <>
              <h1 id="welcome-title" ref={heading} tabIndex={-1}>Check your email</h1>
              <p>We sent a sign-in link to <strong className={styles.address}>{sentEmail}</strong>. Open it in this browser to continue.</p>
              <div className={styles.actions}>
                <button type="button" className={styles.secondary} disabled={sending} onClick={() => void requestLink(sentEmail)}>
                  {sending ? "Sending…" : "Resend link"}
                </button>
                <button type="button" className={styles.secondary} disabled={sending} onClick={useDifferentEmail}>
                  Use a different email
                </button>
              </div>
              <p role="status">{resendMessage}</p>
            </>
          ) : (
            <>
              <h1 id="welcome-title">Sign in to Agui</h1>
              <p>Enter your email to get a sign-in link.</p>
              <form onSubmit={handleSubmit} className={styles.form} aria-busy={sending}>
                <label htmlFor="welcome-email">Email address</label>
                <input
                  ref={emailInput}
                  id="welcome-email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@example.com"
                  readOnly={sending}
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    setError(null);
                  }}
                />
                <button type="submit" className={styles.primary} disabled={!email.trim() || sending}>
                  {sending ? "Sending…" : "Send sign-in link"}
                </button>
              </form>
              <Link className={styles.accessLink} href="/apply">Request workspace access</Link>
            </>
          )}
          {notice && view !== "loading" ? <p className={styles.error} role="alert">{notice}</p> : null}
        </section>
      </main>
    </div>
  );
}
