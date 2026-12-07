import { Suspense } from "react";
import { PagesView } from "@/components/fern/app/pages";

// One placeholder id lets the build prerender this route's shell. Real ids render on demand, per request.
export function generateStaticParams() {
  return [{ id: "_" }];
}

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
