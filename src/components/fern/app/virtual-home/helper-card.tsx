"use client";

import Link from "next/link";
import { relative } from "@/lib/fern/connections";
import { desksFor, isAtWork } from "@/lib/fern/helpers";
import { settingsTabHref } from "@/lib/fern/settings-tabs";
import { useHelpers } from "../../hooks/helpers";
import { Card, type CardProps } from "./cards";
import type { Desk } from "./mates";

/** Whose desk it is. Says only what Fern knows: that it is connected, and when it last used Fern. */
export function HelperCard({ desk, ...card }: CardProps & { desk: Desk }) {
  const { helpers, isError, now } = useHelpers();
  const settings = settingsTabHref("connections");
  if (!helpers) return <Card title="Desk" {...card}><p role={isError ? "alert" : undefined}>{isError ? "Could not read your assistants. Fern tries again in a minute." : "One moment…"}</p></Card>;
  const desks = desksFor(helpers), helper = desks[desk];
  if (!helper) {
    return (
      <Card title="Free desk" {...card}>
        <p>Connect an assistant, such as Claude or Codex, and it works here.</p>
        <Link className="btn btn-a btn-sm" href={settings}>Connect an assistant</Link>
      </Card>
    );
  }
  return (
    <Card title={helper.name} {...card}>
      <p className="vh-what">Connected</p>
      <p>{helper.lastUsedAt ? `Last used Fern ${relative(Date.parse(helper.lastUsedAt), now)}.` : "It has not used Fern in the last 30 days."}</p>
      <p>{isAtWork(helper, now) ? "It is at its desk because it used Fern in the last 5 minutes." : "It sits down when it uses Fern."}</p>
      {desks.rest.length > 0 && <p>Also connected, without a desk: {desks.rest.map((h) => h.name).join(", ")}.</p>}
      <p><Link href={settings}>See your connected apps</Link></p>
    </Card>
  );
}
