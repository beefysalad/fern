import { redirect } from "next/navigation";
import { Suspense } from "react";
import { TicketPage } from "@/components/fern/app/projects/ticket-page";
import { parseRef } from "@/lib/fern/tickets";

// A ticket is only known per request, so this route renders on demand instead of from a prerendered shell.
export const instant = false;

// params is request data, so it is read below a Suspense boundary (cacheComponents).
async function Open({ params }: { params: Promise<{ key: string; number: string }> }) {
  const { key, number } = await params;
  // One address per ticket: two pages of the same ticket would each keep their own text.
  if (/^[a-z]+$/i.test(key) && key !== key.toUpperCase()) redirect(`/projects/${key.toUpperCase()}/${number}`);
  // Only a plain positive whole number names a ticket: not 012, +12 or 1.0.
  const ref = parseRef(`${key}-${number}`);
  const projectKey = ref?.key ?? key.toUpperCase();
  return <TicketPage key={`${projectKey}-${ref?.number}`} projectKey={projectKey} number={ref?.number ?? null} />;
}

export default function Page({ params }: { params: Promise<{ key: string; number: string }> }) {
  return (
    <Suspense fallback={null}>
      <Open params={params} />
    </Suspense>
  );
}
