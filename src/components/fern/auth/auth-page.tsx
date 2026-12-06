"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { LogoLink } from "../landing/site-nav";
import { ThemeToggle } from "../theme";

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

export function AuthPage() {
  const router = useRouter();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [show, setShow] = useState(false);
  const [errs, setErrs] = useState<{ name?: string; email?: string; pw?: string }>({});
  const [busy, setBusy] = useState<null | "form" | "google">(null);
  const up = mode === "up";

  // Prototype only: no backend is wired yet, so "signing in" just opens the demo app.
  const finish = (kind: "form" | "google") => {
    setBusy(kind);
    setTimeout(() => router.push("/today"), 900);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n: typeof errs = {};
    if (up && !name.trim()) n.name = "Tell us what to call you.";
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) n.email = "Enter a valid email address.";
    if (pw.length < 8) n.pw = "Use at least 8 characters.";
    setErrs(n);
    if (!Object.keys(n).length) finish("form");
  };

  const item = (i: number) => ({
    initial: { opacity: 0, y: 14 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.7, ease, delay: 0.08 + i * 0.07 },
  });

  return (
    <main
      className="auth"
      onPointerMove={(e) => {
        const el = e.currentTarget;
        const r = el.getBoundingClientRect();
        el.style.setProperty("--mx", e.clientX - r.left + "px");
        el.style.setProperty("--my", e.clientY - r.top + "px");
      }}
    >
      <div className="hero-bg" />
      <div className="hero-grid" />
      <div className="auth-bar">
        <LogoLink />
        <div className="r">
          <ThemeToggle />
        </div>
      </div>

      <motion.div className="auth-card" initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.8, ease }}>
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
          <button type="button" className="btn btn-g" disabled={busy !== null} onClick={() => finish("google")}>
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

          <button className="btn btn-p auth-go" disabled={busy !== null}>
            {busy === "form" ? <span className="spin" /> : up ? "Create account" : "Sign in"}
          </button>
        </motion.form>

        <motion.div className="auth-switch" {...item(3)}>
          {up ? "Already have an account?" : "New to Fern?"}
          <button
            type="button"
            onClick={() => {
              setMode(up ? "in" : "up");
              setErrs({});
            }}
          >
            {up ? "Sign in" : "Create an account"}
          </button>
        </motion.div>
      </motion.div>

      <motion.p className="auth-note" {...item(4)}>
        Prototype: sign-in isn&apos;t connected to a backend yet, so any valid details open the demo.
      </motion.p>
    </main>
  );
}
