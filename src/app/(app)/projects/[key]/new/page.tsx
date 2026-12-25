import { redirect } from "next/navigation";
import { Suspense } from "react";
import { NewTicketPage } from "@/components/fern/app/projects/new-ticket-page";

// A project is only known per request, so this route renders on demand instead of from a prerendered shell.
export const instant = false;

// params is request data, so it is read below a Suspense boundary (cacheComponents).
async function Open({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (/^[a-z]+$/i.test(key) && key !== key.toUpperCase()) redirect(`/projects/${key.toUpperCase()}/new`);
  return <NewTicketPage key={key} projectKey={key} />;
}

export default function Page({ params }: { params: Promise<{ key: string }> }) {
  return (
    <Suspense fallback={null}>
      <Open params={params} />
    </Suspense>
  );
}
