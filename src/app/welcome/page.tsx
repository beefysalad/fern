import { Suspense } from "react";
import { redirect } from "next/navigation";
import { OnboardingFlow } from "@/components/fern/onboarding/flow";
import { getPreferences } from "@/server/preferences";
import { requireUser } from "@/server/session";

// Request-time session access sits below Suspense (cacheComponents), like the (app) layout.
async function Welcome() {
  const user = await requireUser();
  const prefs = await getPreferences(user.id).catch(() => null);
  // Finished, or no preference row to save into: nothing to onboard, go to the app.
  if (!prefs || prefs.onboardedAt) redirect("/today");
  return <OnboardingFlow initialName={user.name} />;
}

export default function WelcomePage() {
  return (
    <Suspense fallback={null}>
      <Welcome />
    </Suspense>
  );
}
