import { Suspense } from "react";
import { EditProject } from "@/components/fern/app/projects/project-form";
import { storageReady } from "@/server/storage";

// A project's code is only known per request, so this route renders on demand instead of from a prerendered shell.
export const instant = false;

// params is request data, so it is read below a Suspense boundary (cacheComponents).
async function Edit({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  return <EditProject projectKey={key.toUpperCase()} logos={storageReady()} />;
}

export default function Page({ params }: { params: Promise<{ key: string }> }) {
  return (
    <Suspense fallback={null}>
      <Edit params={params} />
    </Suspense>
  );
}
