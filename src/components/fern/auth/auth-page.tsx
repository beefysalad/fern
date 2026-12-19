"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import { authClient } from "@/lib/auth-client";
import { LogoLink } from "../landing/site-nav";
import { Icon } from "../icon";
import { ThemeToggle } from "../theme";
import { TurnstileWidget } from "./turnstile-widget";
import { googleSignInErrorMessage } from "./errors";
import { safeNext } from "@/lib/fern/safe-next";
import { desktopUrl, getFernDesktop, googleActionNow, googleClickAction, useFernDesktop } from "@/lib/fern/desktop";

const ease = [0.2, 0.7, 0.2, 1] as const;

function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || null;

function FieldError({ msg }: { msg?: string }) {
  return (
    <AnimatePresence initial={false}>
      {msg && (
        <motion.div
          className="aerr"
          initial={{ opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          exit={{ opacity: 0, height: 0 }}
          transition={{ duration: 0.25, ease }}
        >
          {msg}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** `next` is the already validated place to land after confirming, the same one the first email used. */
function CheckInbox({ email, returning, next, onBack }: { email: string; returning: boolean; next: string; onBack: () => void }) {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const resend = async () => {
    setState("sending");
    try {
      const res = await authClient.sendVerificationEmail({ email, callbackURL: next });
      setState(res.error ? "error" : "sent");
    } catch { setState("error"); }
  };
  return (
    <div role="status">
      <h1>{returning ? "One more step" : "Check your email"}</h1>
      {returning ? (
        <p className="auth-sub">Your password is right. Before you sign in, confirm <b>{email}</b>. We just sent you a fresh link, so open it and you will be signed in.</p>
      ) : (
        <>
          <p className="auth-sub">We sent a confirmation link to <b>{email}</b>. Open it to finish setting up your account.</p>
          <p className="auth-sub">No email after a few minutes? Check spam. If this address already has an account, sign in or reset your password instead.</p>
        </>
      )}
      <button type="button" className="btn btn-s" disabled={state === "sending" || state === "sent"} onClick={resend}>
        {state === "sending" ? <span className="spin" /> : state === "sent" ? "Sent again" : "Send it again"}
      </button>
      {state === "error" && <div className="aerr" role="alert">Couldn&apos;t send that. Try again in a minute.</div>}
      <div className="auth-switch"><button type="button" onClick={onBack}>Back to sign in</button></div>
    </div>
  );
}

function ForgotPassword({ initialEmail, onBack }: { initialEmail: string; onBack: () => void }) {
  const [email, setEmail] = useState(initialEmail);
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string>();
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError("Enter a valid email address.");
    // The bot check covers password reset too, so the server rejects the request without its token.
    if (TURNSTILE_SITE_KEY && !captchaToken) return setError("Finish the security check first.");
    setError(undefined);
    setState("sending");
    try {
      const res = await authClient.requestPasswordReset({
        email: email.trim(), redirectTo: "/auth/reset",
        fetchOptions: captchaToken ? { headers: { "x-captcha-response": captchaToken } } : undefined,
      });
      if (res.error) throw new Error(res.error.code);
      setState("sent");
    } catch {
      setState("idle");
      setError("Couldn't send that. Try again in a minute.");
      // A Turnstile token is single-use, so get a fresh one for the retry.
      if (TURNSTILE_SITE_KEY) setCaptchaResetKey((k) => k + 1);
    }
  };
  if (state === "sent") {
    return (
      <div role="status">
        <h1>Check your email</h1>
        <p className="auth-sub">If an account exists for <b>{email.trim()}</b>, a link to choose a new password is on its way. It works for one hour.</p>
        <div className="auth-switch"><button type="button" onClick={onBack}>Back to sign in</button></div>
      </div>
    );
  }
  return (
    <form onSubmit={submit} noValidate>
      <h1>Forgot your password?</h1>
      <p className="auth-sub">Enter your email and we&apos;ll send you a link to choose a new one.</p>
      <label className={"afld" + (error ? " err" : "")}>
        <span>Email</span>
        <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
        <FieldError msg={error} />
      </label>
      {TURNSTILE_SITE_KEY ? <TurnstileWidget siteKey={TURNSTILE_SITE_KEY} onToken={setCaptchaToken} resetKey={captchaResetKey} /> : null}
      <button className="btn btn-p auth-go" disabled={state === "sending" || (Boolean(TURNSTILE_SITE_KEY) && !captchaToken)}>{state === "sending" ? <span className="spin" /> : "Send reset link"}</button>
      <div className="auth-switch"><button type="button" onClick={onBack}>Back to sign in</button></div>
    </form>
  );
}

const EXISTS = "This email already has a Fern account. Sign in with your password first and confirm your email. Then Google will work too.";

function oauthErrorMessage(code: string): string {
  if (code === "account_not_linked" || code === "unable_to_link_account") return EXISTS;
  return "Google sign-in didn't work. Try again, or use your email and password.";
}

function formError(code: string | undefined, signingUp: boolean): { email?: string; pw?: string; form?: string } {
  switch (code) {
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return { email: "An account with this email already exists. Sign in instead." };
    case "PASSWORD_TOO_SHORT":
      return { pw: "Use at least 8 characters." };
    case "INVALID_EMAIL_OR_PASSWORD":
    case "INVALID_PASSWORD":
      return { pw: "Incorrect email or password." };
    case "INVALID_EMAIL":
      return { email: "Enter a valid email address." };
    case "EMAIL_NOT_VERIFIED":
      return { form: "Confirm your email first. We just sent you a new link." };
    default:
      return { form: signingUp ? "Could not create your account. Try again." : "Could not sign you in. Try again." };
  }
}

export function AuthPage() {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [view, setView] = useState<"form" | "check" | "forgot">("form");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [show, setShow] = useState(false);
  const [errs, setErrs] = useState<{ name?: string; email?: string; pw?: string; form?: string }>({});
  const [busy, setBusy] = useState<null | "form" | "google">(null);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);
  const up = mode === "up";
  const desktop = useFernDesktop();
  const googleAction = googleClickAction(desktop);

  // Google redirects back here with ?error=... when it could not sign the person in.
  // Read through a store so server and client agree on first render.
  const search = useSyncExternalStore(
    () => () => {},
    () => window.location.search,
    () => "",
  );
  const [oauthSeen, setOauthSeen] = useState(false);
  const params = new URLSearchParams(search);
  const oauthCode = params.get("error");
  // Where to land after signing in: the page that sent the person here, if it is on this site.
  const next = safeNext(params.get("next"));
  // The desktop app lands here with ?desktop=failed when a browser sign-in did not finish.
  const desktopFailed = params.get("desktop") === "failed" && !oauthSeen;
  const formMsg = errs.form ?? (oauthCode && !oauthSeen ? oauthErrorMessage(oauthCode) : desktopFailed ? "Sign-in didn't finish. Try again." : undefined);

  const done = () => {
    queryClient.clear(); // nothing cached before this sign-in may be shown to this account
    window.location.assign(next); // a full reload resets the root FernProvider's private in-memory state
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setOauthSeen(true);
    const n: typeof errs = {};
    if (up && !name.trim()) n.name = "Tell us what to call you.";
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) n.email = "Enter a valid email address.";
    if (pw.length < 8) n.pw = "Use at least 8 characters.";
    setErrs(n);
    if (Object.keys(n).length) return;

    if (TURNSTILE_SITE_KEY && !captchaToken) {
      setErrs({ form: "Finish the security check first." });
      return;
    }

    setBusy("form");
    const fetchOptions = captchaToken ? { headers: { "x-captcha-response": captchaToken } } : undefined;
    try {
      const res = up
        ? await authClient.signUp.email({ name: name.trim(), email: email.trim(), password: pw, callbackURL: next, fetchOptions })
        : await authClient.signIn.email({ email: email.trim(), password: pw, callbackURL: next, fetchOptions });
      if (res.error) {
        // Not a failure: the password was right, the address just needs confirming. A fresh link is already on its way.
        if (!up && res.error.code === "EMAIL_NOT_VERIFIED") {
          setView("check");
          setBusy(null);
          return;
        }
        setErrs(formError(res.error.code, up));
        setBusy(null);
        // A Turnstile token is single-use, so get a fresh one for the retry.
        if (TURNSTILE_SITE_KEY) setCaptchaResetKey((k) => k + 1);
        return;
      }
      // With email confirmation on, sign-up returns no session: the person has to open the emailed link first.
      if (up && !("token" in (res.data ?? {}) && res.data?.token)) {
        setView("check");
        setBusy(null);
        return;
      }
      done();
    } catch {
      setErrs({ form: "Could not reach the server. Check your connection and try again." });
      setBusy(null);
      if (TURNSTILE_SITE_KEY) setCaptchaResetKey((k) => k + 1);
    }
  };

  const google = async () => {
    setOauthSeen(true);
    setErrs({});
    // Decide from the live marker, not render state: a click replayed during hydration must not start the browser flow in the app window.
    const action = googleActionNow();
    if (action === "wait") return;
    if (action === "desktop") {
      // Google refuses embedded webviews, so the shell opens the system browser and signs this window in when it comes back.
      const shell = getFernDesktop();
      if (shell) window.location.assign(desktopUrl("/desktop/start-google", {}, shell));
      return;
    }
    setBusy("google");
    try {
      const res = await authClient.signIn.social({ provider: "google", callbackURL: next, errorCallbackURL: next === "/today" ? "/auth" : `/auth?next=${encodeURIComponent(next)}` });
      if (res.error) {
        setErrs({ form: googleSignInErrorMessage(res.error) });
        setBusy(null);
      }
    } catch {
      setErrs({ form: googleSignInErrorMessage({}) });
      setBusy(null);
    }
  };

  const item = (i: number) => ({
    initial: { opacity: 0, y: 14 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.7, ease, delay: 0.08 + i * 0.07 },
  });

  return (
    <main className="auth">
      <motion.aside className="auth-brand" initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.8, ease }}>
        <svg className="auth-brand-art" aria-hidden="true" viewBox="0 0 700 700" width="700" height="700">
          <circle cx="350" cy="350" r="300" fill="none" stroke="currentColor" strokeWidth="4" />
          <circle cx="350" cy="350" r="210" fill="none" stroke="currentColor" strokeWidth="3" />
          <circle cx="350" cy="350" r="120" fill="none" stroke="currentColor" strokeWidth="3" />
        </svg>
        <LogoLink />
        <div className="auth-brand-mid">
          <h2>
            Your whole day, <em>sorted.</em>
          </h2>
          <div className="auth-brand-cards">
            <div className="auth-brand-card a">
              <span className="ic">
                <Icon n="check" />
              </span>
              <span>
                <b>Plan today</b>
                <span>Tasks, events and reminders in one view.</span>
              </span>
            </div>
            <div className="auth-brand-card b">
              <b>Habits, bills and the calendar, all in one quiet place.</b>
            </div>
          </div>
        </div>
        <span className="auth-brand-foot">A calm life OS for you and your people.</span>
      </motion.aside>

      <header className="auth-mhead">
        <div className="auth-mbar">
          <LogoLink />
          <ThemeToggle />
        </div>
        <p className="auth-mtitle" aria-hidden="true">
          {up ? (
            <>
              Join <em>Fern.</em>
            </>
          ) : (
            <>
              Welcome <em>back.</em>
            </>
          )}
        </p>
      </header>

      <div className="auth-main">
        <div className="auth-theme">
          <ThemeToggle />
        </div>
      <motion.div className="auth-card" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease }}>
        {view === "check" ? (
          <CheckInbox email={email.trim()} returning={mode === "in"} next={next} onBack={() => { setView("form"); setMode("in"); setPw(""); }} />
        ) : view === "forgot" ? (
          <ForgotPassword initialEmail={email} onBack={() => setView("form")} />
        ) : (
        <>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={mode}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease }}
          >
            <h1>{up ? "Create your account" : "Welcome back"}</h1>
            <p className="auth-sub">{up ? "One calm page for your whole life." : "Sign in to pick up where you left off."}</p>
          </motion.div>
        </AnimatePresence>

        <motion.div {...item(0)}>
          <button type="button" className="btn btn-g" disabled={busy !== null || googleAction === "wait"} onClick={google}>
            {busy === "google" ? <span className="spin" /> : <GoogleLogo />}
            Continue with Google
          </button>
        </motion.div>

        <motion.div className="auth-or" {...item(1)}>
          or
        </motion.div>

        <motion.form onSubmit={submit} noValidate {...item(2)}>
          <AnimatePresence initial={false}>
            {up && (
              <motion.div
                key="name"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.3, ease }}
                style={{ overflow: "hidden" }}
              >
                <label className={"afld" + (errs.name ? " err" : "")}>
                  <span>Name</span>
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Patrick" autoComplete="name" />
                  <FieldError msg={errs.name} />
                </label>
              </motion.div>
            )}
          </AnimatePresence>

          <label className={"afld" + (errs.email ? " err" : "")}>
            <span>Email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" />
            <FieldError msg={errs.email} />
          </label>

          <label className={"afld" + (errs.pw ? " err" : "")}>
            <span>Password</span>
            <div className="box">
              <input
                type={show ? "text" : "password"}
                value={pw}
                onChange={(e) => setPw(e.target.value)}
                placeholder="At least 8 characters"
                autoComplete={up ? "new-password" : "current-password"}
                style={{ paddingRight: 44 }}
              />
              <button type="button" className="eye" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)}>
                {show ? "Hide" : "Show"}
              </button>
            </div>
            <FieldError msg={errs.pw} />
          </label>

          {!up && <button type="button" className="auth-forgot" onClick={() => { setView("forgot"); setErrs({}); setOauthSeen(true); }}>Forgot password?</button>}
          <FieldError msg={formMsg} />
          {TURNSTILE_SITE_KEY ? <TurnstileWidget siteKey={TURNSTILE_SITE_KEY} onToken={setCaptchaToken} resetKey={captchaResetKey} /> : null}
          <button className="btn btn-p auth-go" disabled={busy !== null || (Boolean(TURNSTILE_SITE_KEY) && !captchaToken)}>
            {busy === "form" ? <span className="spin" /> : up ? "Create account" : "Sign in"}
          </button>
        </motion.form>

        {up && <p className="auth-legal">By creating an account you agree to the <Link href="/terms" target="_blank">Terms of Service</Link> and <Link href="/privacy" target="_blank">Privacy Policy</Link>.</p>}

        <motion.div className="auth-switch" {...item(3)}>
          {up ? "Already have an account?" : "New to Fern?"}
          <button
            type="button"
            onClick={() => {
              setMode(up ? "in" : "up");
              setOauthSeen(true);
              setErrs({});
            }}
          >
            {up ? "Sign in" : "Create an account"}
          </button>
        </motion.div>
        </>
        )}
      </motion.div>
      </div>
    </main>
  );
}
