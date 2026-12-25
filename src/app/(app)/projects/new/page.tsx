import { Suspense } from "react";
import { connection } from "next/server";
import { ProjectForm } from "@/components/fern/app/projects/project-form";
import { storageReady } from "@/server/storage";

// Whether logos can be stored is a setting of the running server, not of the build, so this route renders on demand.
export const instant = false;

async function New() {
  await connection();
  return <ProjectForm logos={storageReady()} />;
}

export default function Page() {
  return (
    <Suspense fallback={null}>
      <New />
    </Suspense>
  );
}
