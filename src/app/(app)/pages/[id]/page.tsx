import { Suspense } from "react";
import { PagesView } from "@/components/fern/app/pages";

// A page id is only known per request, so this route renders on demand instead of from a prerendered shell.
export const instant = false;

// params is request data, so it is read below a Suspense boundary (cacheComponents).
async function Open({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <PagesView mode="page" id={id} />;
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={null}>
      <Open params={params} />
    </Suspense>
  );
}
