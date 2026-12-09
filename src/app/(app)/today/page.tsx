import { Suspense } from "react";
import { TodayView } from "@/components/fern/app/today";
import { firstNameOf } from "@/lib/fern/briefing";
import { requireUser } from "@/server/session";

// Reading the session happens at request time, so it sits below a Suspense boundary and the page itself stays sync.
async function Hello() {
  const user = await requireUser();
  const first = firstNameOf(user.name);
  return first ? <b>Hi {first}! </b> : null;
}

export default function Page() {
  return <TodayView briefingHello={<Suspense fallback={null}><Hello /></Suspense>} />;
}
