import { Suspense } from "react";
import { ProjectPage } from "@/components/fern/app/projects/project-page";

// A project is only known per request, so this route renders on demand instead of from a prerendered shell.
export const instant = false;

// params is request data, so it is read below a Suspense boundary (cacheComponents).
async function Open({ params }: { params: Promise<{ key: string }> }) {
  const key = (await params).key.toUpperCase();
  // Keyed, so a filter or a half-typed ticket never carries over to another project.
  return <ProjectPage key={key} projectKey={key} />;
}

export default function Page({ params }: { params: Promise<{ key: string }> }) {
  return (
    <Suspense fallback={null}>
      <Open params={params} />
    </Suspense>
  );
}
