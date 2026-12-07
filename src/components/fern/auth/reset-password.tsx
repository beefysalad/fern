"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";
import Link from "next/link";
import { authClient } from "@/lib/auth-client";
import { LogoLink } from "../landing/site-nav";
import { ThemeToggle } from "../theme";

export function ResetPassword() {
  const search = useSyncExternalStore(() => () => {}, () => window.location.search, () => "");
  const params = new URLSearchParams(search);
  const token = params.get("token");
  const bad = params.get("error") || (search && !token);
  const [pw, setPw] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string>();
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (pw.length < 8) return setError("Use at least 8 characters.");
    if (!token) return;
    setError(undefined);
    setState("sending");
    try {
      const res = await authClient.resetPassword({ newPassword: pw, token });
      if (res.error) {
        setError(res.error.code === "INVALID_TOKEN" ? "This link has expired or was already used. Ask for a new one." : res.error.code === "PASSWORD_TOO_SHORT" ? "Use at least 8 characters." : "Couldn't change your password. Try again.");
        setState("idle");
        return;
      }
      setState("done");
    } catch {
      setError("Could not reach the server. Check your connection and try again.");
      setState("idle");
    }
  };

  return (
    <main className="auth">
      <header className="auth-mhead">
        <div className="auth-mbar"><LogoLink /><ThemeToggle /></div>
        <p className="auth-mtitle" aria-hidden="true">New <em>password.</em></p>
      </header>
      <div className="auth-main">
        <div className="auth-card">
          {state === "done" ? (
            <div role="status">
              <h1>Password changed</h1>
              <p className="auth-sub">You can sign in with your new password now.</p>
              <Link className="btn btn-p auth-go" href="/auth">Sign in</Link>
            </div>
          ) : bad ? (
            <div role="alert">
              <h1>This link doesn&apos;t work</h1>
              <p className="auth-sub">It may have expired or already been used. Ask for a new one from the sign-in page.</p>
              <Link className="btn btn-p auth-go" href="/auth">Back to sign in</Link>
            </div>
          ) : (
            <form onSubmit={submit} noValidate>
              <h1>Choose a new password</h1>
              <p className="auth-sub">Pick something you don&apos;t use anywhere else.</p>
              <label className={"afld" + (error ? " err" : "")}>
                <span>New password</span>
                <div className="box">
                  <input type={show ? "text" : "password"} value={pw} onChange={(e) => setPw(e.target.value)} placeholder="At least 8 characters" autoComplete="new-password" style={{ paddingRight: 44 }} />
                  <button type="button" className="eye" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</button>
                </div>
                {error && <div className="aerr">{error}</div>}
              </label>
              <button className="btn btn-p auth-go" disabled={state === "sending" || !token}>{state === "sending" ? <span className="spin" /> : "Change password"}</button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
