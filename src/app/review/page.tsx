import type { Metadata } from "next";
import { Suspense } from "react";
import { ReviewPage } from "@/components/fern/landing/review";
import { getMyFeedback, getReviewSummary, listPublicComments } from "@/server/feedback";
import { getSessionUser } from "@/server/session";

export const metadata: Metadata = { title: "Reviews · Fern", description: "Enjoyed Fern or found it useful? Tell me how it is going." };

async function ReviewData() {
  const user = await getSessionUser();
  const [summary, initial, firstComments] = await Promise.all([getReviewSummary(), user ? getMyFeedback(user.id) : null, listPublicComments()]);
  return <ReviewPage summary={summary} signedIn={!!user} initial={initial} firstComments={firstComments} />;
}

// Reads the session and live ratings, so it streams in behind a boundary.
export default function Review() {
  return <Suspense fallback={null}><ReviewData /></Suspense>;
}
