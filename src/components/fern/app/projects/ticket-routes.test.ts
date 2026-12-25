import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import TicketRoute from "@/app/(app)/projects/[key]/[number]/page";
import NewRoute from "@/app/(app)/projects/[key]/new/page";

vi.mock("./ticket-page", () => ({ TicketPage: () => null }));
vi.mock("./new-ticket-page", () => ({ NewTicketPage: () => null }));

type Drawn = ReactElement<{ children: ReactElement<{ params: unknown }>; projectKey: string; number: number | null }>;

/** Runs the part of a route below its Suspense boundary: what it draws, or the address it redirects to. */
async function open(route: ReactElement): Promise<Drawn | string> {
  const inner = (route as Drawn).props.children;
  try {
    return await (inner.type as (props: unknown) => Promise<Drawn>)(inner.props);
  } catch (error) {
    return (error as { digest: string }).digest.split(";")[2];
  }
}
const ticket = (key: string, number: string) => open(TicketRoute({ params: Promise.resolve({ key, number }) }));

describe("ticket addresses", () => {
  it("send a lower-case code to the one address a ticket has", async () => {
    expect(await ticket("fern", "12")).toBe("/projects/FERN/12");
    expect(await open(NewRoute({ params: Promise.resolve({ key: "Fern" }) }))).toBe("/projects/FERN/new");
  });

  it("open a ticket for a plain positive whole number only", async () => {
    expect(((await ticket("FERN", "12")) as Drawn).props).toMatchObject({ projectKey: "FERN", number: 12 });
    for (const number of ["0", "012", "-1", "1.5", "abc", "12abc", "99999999999"]) expect(((await ticket("FERN", number)) as Drawn).props.number, number).toBeNull();
  });
});
