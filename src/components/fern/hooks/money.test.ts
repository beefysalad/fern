import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import type { MoneyOverview } from "@/server/money";

const m = vi.hoisted(() => ({
  client: undefined as unknown,
  pending: [] as Promise<unknown>[],
  markBillPaid: vi.fn(),
  recordExpense: vi.fn(),
}));
vi.mock("@tanstack/react-query", async (orig) => {
  const real = await orig<typeof import("@tanstack/react-query")>();
  return {
    ...real,
    useQueryClient: () => m.client,
    useQuery: () => ({ data: undefined }),
    useMutation: (o: { mutationFn: (v: unknown) => Promise<unknown> }) => ({
      mutate: (v: unknown) => { m.pending.push(o.mutationFn(v).catch(() => {})); },
      mutateAsync: (v: unknown) => o.mutationFn(v),
    }),
  };
});
vi.mock("@/app/actions/money", () => ({
  createBill: vi.fn(), createSubscription: vi.fn(), deleteBill: vi.fn(), deleteSubscription: vi.fn(), fetchMoney: vi.fn(),
  markBillPaid: m.markBillPaid, recordExpense: m.recordExpense,
}));
vi.mock("../store", () => ({ useFern: () => ({ toast: vi.fn(), requestRefresh: vi.fn() }) }));
vi.mock("./account", () => ({ useAccountDay: () => ({ userId: "u", today: "2026-12-16" }) }));

import { qk } from "@/components/query-keys";
import { useMoney } from "./money";

const base: MoneyOverview = {
  month: "2026-12", today: "2026-12-16", spentCents: 0,
  byCategory: { HOUSING: 0, FOOD: 0, TRANSPORT: 0, FUN: 0, HEALTH: 0, OTHER: 0 },
  monthlySubscriptionCents: 0, transactions: [],
  bills: [{ id: "b1", name: "Rent", category: "HOUSING", amountCents: 50000, dueDate: "2026-12-20", paidAt: null }],
  subscriptions: [],
};
const key = [...qk.money("u", "2026-12"), "2026-12-16"];
const setup = () => {
  const client = new QueryClient();
  client.setQueryData(key, base);
  m.client = client;
  return { client, data: () => client.getQueryData<MoneyOverview>(key)! };
};
const deferred = () => { let resolve!: (v?: unknown) => void, reject!: (e: unknown) => void; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const tick = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => { vi.clearAllMocks(); m.pending = []; });

describe("useMoney optimistic paths", () => {
  it("shows a bill as paid while saving, and unpaid again when saving fails", async () => {
    const { data } = setup();
    const send = deferred();
    m.markBillPaid.mockReturnValue(send.promise);
    useMoney().pay("b1");
    await tick();
    expect(data().bills[0].paidAt).not.toBeNull();
    send.reject(new Error("nope"));
    await Promise.all(m.pending);
    expect(data().bills[0].paidAt).toBeNull();
  });

  it("shows a new expense at once and removes the temporary row when saving fails", async () => {
    const { data } = setup();
    const send = deferred();
    m.recordExpense.mockReturnValue(send.promise);
    const done = useMoney().addExpense("coffee 4.50");
    await tick();
    expect(data().transactions).toHaveLength(1);
    expect(data().transactions[0].id.startsWith("tmp-")).toBe(true);
    expect(data().spentCents).toBe(450);
    send.reject(new Error("nope"));
    expect(await done).toBe(false);
    expect(data().transactions).toHaveLength(0);
    expect(data().spentCents).toBe(0);
  });

  it("leaves the cached month alone for an expense that falls outside it", async () => {
    const { client, data } = setup();
    client.setQueryData(key, { ...base, month: "2026-11" });
    const send = deferred();
    m.recordExpense.mockReturnValue(send.promise);
    const done = useMoney().addExpense("coffee 4.50");
    await tick();
    expect(m.recordExpense).toHaveBeenCalled();
    expect(data().transactions).toHaveLength(0);
    expect(data().spentCents).toBe(0);
    send.resolve({});
    expect(await done).toBe(true);
  });
});
