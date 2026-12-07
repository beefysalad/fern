"use client";

import { useId, useState, type FormEvent } from "react";
import { sendFeedback } from "@/app/actions/feedback";
import { MESSAGE_MAX, RATING_LABELS } from "@/lib/fern/feedback-input";
import type { MyFeedback } from "@/server/feedback";
import { Icon } from "./icon";

export function Stars({ value, size = 28, onPick }: { value: number; size?: number; onPick?: (n: number) => void }) {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  return (
    <span className="rv-stars" role={onPick ? "radiogroup" : "img"} aria-label={onPick ? "Your rating" : `${value} out of 5 stars`} onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => {
        const star = (
          <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
            <path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" fill="currentColor" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
          </svg>
        );
        return onPick ? (
          <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} ${n === 1 ? "star" : "stars"}, ${RATING_LABELS[n - 1]}`} className={"rv-star" + (n <= shown ? " on" : "")} onMouseEnter={() => setHover(n)} onFocus={() => setHover(n)} onBlur={() => setHover(0)} onClick={() => onPick(n)}>{star}</button>
        ) : (
          <span key={n} className={"rv-star" + (n <= shown ? " on" : "")}>{star}</span>
        );
      })}
    </span>
  );
}

/** The rating form used on the public /review page and in Settings. */
export function FeedbackForm({ initial, signedIn, onSent }: { initial?: MyFeedback | null; signedIn: boolean; onSent?: () => void }) {
  const id = useId();
  const [rating, setRating] = useState(initial?.rating ?? 0);
  const [message, setMessage] = useState(initial?.message ?? "");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [showPublic, setShowPublic] = useState(initial?.showPublic ?? false);
  const [website, setWebsite] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!rating) return setError("Pick a star rating first.");
    setError(null);
    setState("sending");
    try {
      await sendFeedback({ rating, message, name, email, showPublic, website });
      setState("sent");
      onSent?.();
    } catch (err) {
      setState("idle");
      setError(err instanceof Error && /Too many/.test(err.message) ? err.message : "Couldn't send that. Please check your email address and try again.");
    }
  };

  if (state === "sent") {
    return (
      <div className="rv-thanks" role="status">
        <span className="rv-tick"><Icon n="check" /></span>
        <div>
          <h3>Thank you. That means a lot.</h3>
          <p>Your feedback is saved. If you left a note, I read every one.</p>
          <button type="button" className="btn btn-s btn-sm" onClick={() => setState("idle")}>{signedIn ? "Change my rating" : "Send another"}</button>
        </div>
      </div>
    );
  }
  return (
    <form className="rv-form" onSubmit={submit} noValidate>
      <div className="rv-q" id={id + "q"}>How useful is Fern to you?</div>
      <div className="rv-rate">
        <Stars value={rating} onPick={setRating} />
        <span className="rv-lab" aria-live="polite">{rating ? RATING_LABELS[rating - 1] : "Tap a star"}</span>
      </div>
      <label className="rv-lb" htmlFor={id + "m"}>What do you like, or what should be better? <span>optional</span></label>
      <textarea id={id + "m"} className="rv-in" rows={4} maxLength={MESSAGE_MAX} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="The Today page keeps my day in one place. I would love…" />
      {!signedIn && (
        <div className="rv-two">
          <div><label className="rv-lb" htmlFor={id + "n"}>Name <span>optional</span></label><input id={id + "n"} className="rv-in" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="First name is fine" autoComplete="given-name" /></div>
          <div><label className="rv-lb" htmlFor={id + "e"}>Email <span>only if you want a reply</span></label><input id={id + "e"} className="rv-in" type="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" /></div>
        </div>
      )}
      <label className="rv-chk"><input type="checkbox" checked={showPublic} disabled={!message.trim()} onChange={(e) => setShowPublic(e.target.checked)} /> OK to show my comment publicly (first name only)</label>
      {/* A trap for bots: people never see or fill this in. */}
      <input className="rv-hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} name="website" />
      {error && <p className="rv-err" role="alert">{error}</p>}
      <div className="rv-act">
        <button type="submit" className="btn btn-a" disabled={state === "sending"}>{state === "sending" ? "Sending…" : initial ? "Update feedback" : "Send feedback"}</button>
        <span>{signedIn ? "Sent with your account, so I can follow up." : "Never shown with your email."}</span>
      </div>
    </form>
  );
}
