import type { Metadata } from "next";
import { Suspense } from "react";
import { ReviewPage } from "@/components/fern/landing/review";
import { getMyFeedback, getReviewSummary } from "@/server/feedback";
import { getSessionUser } from "@/server/session";

export const metadata: Metadata = { title: "Review Fern", description: "Enjoyed Fern or found it useful? Tell me how it is going." };

async function ReviewData() {
  const user = await getSessionUser();
  const [summary, initial] = await Promise.all([getReviewSummary(), user ? getMyFeedback(user.id) : null]);
  return <ReviewPage summary={summary} signedIn={!!user} initial={initial} />;
}

// Reads the session and live ratings, so it streams in behind a boundary.
export default function Review() {
  return <Suspense fallback={null}><ReviewData /></Suspense>;
}
