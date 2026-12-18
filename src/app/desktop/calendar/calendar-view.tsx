import { ConsentCard } from "@/components/fern/app/oauth-consent";
import { ContinueForm } from "./continue-form";
import type { IntentView } from "./state";

const h1 = { fontSize: 24, lineHeight: 1.3, letterSpacing: "-.03em", margin: 0, overflowWrap: "anywhere" } as const;
const sub = { margin: 0, color: "var(--text-2)" } as const;

export function CalendarView({ view, intent }: { view: IntentView; intent: string }) {
  if (view.kind === "invalid") {
    return (
      <ConsentCard>
        <h1 style={h1}>This link has expired</h1>
        <p style={sub}>Start again from the Fern desktop app.</p>
      </ConsentCard>
    );
  }
  if (view.kind === "mismatch") {
    return (
      <ConsentCard>
        <h1 style={h1}>This browser is signed in as {view.email}</h1>
        <p style={sub}>That isn&apos;t the account in the Fern desktop app. Switch to the account you use in the app to connect its calendar.</p>
        <ContinueForm intent={intent} canContinue={false} />
      </ConsentCard>
    );
  }
  return (
    <ConsentCard>
      <h1 style={h1}>Connect Google Calendar to {view.email}?</h1>
      <p style={sub}>Fern will ask Google for access to your calendar events. When it is done, come back to the Fern desktop app.</p>
      <ContinueForm intent={intent} canContinue />
    </ConsentCard>
  );
}
