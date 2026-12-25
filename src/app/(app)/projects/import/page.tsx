import { Suspense } from "react";
import { ImportPage } from "@/components/fern/app/projects/import-page";

// The project to import into is in the address, so this route renders on demand.
export const instant = false;

async function Open({ searchParams }: { searchParams: Promise<{ project?: string | string[] }> }) {
  const { project } = await searchParams;
  const wanted = typeof project === "string" ? project : "";
  return <ImportPage key={wanted} wanted={wanted} />;
}

export default function Page({ searchParams }: { searchParams: Promise<{ project?: string | string[] }> }) {
  return (
    <Suspense fallback={null}>
      <Open searchParams={searchParams} />
    </Suspense>
  );
}
