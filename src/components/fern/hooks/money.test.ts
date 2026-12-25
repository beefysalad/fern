import { afterEach, describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import type { MoneyOverview } from "@/server/money";

const m = vi.hoisted(() => ({
  client: undefined as unknown,
  pending: [] as Promise<unknown>[],
  markBillPaid: vi.fn(),
  recordExpense: vi.fn(),
  undoBillPaid: vi.fn(), deleteBill: vi.fn(), undoDeleteBill: vi.fn(), skipBillOnce: vi.fn(), editBill: vi.fn(),
  toast: vi.fn(),
}));
vi.mock("@tanstack/react-query", async (orig) => {
  const real = await orig<typeof import("@tanstack/react-query")>();
  return {
    ...real,
    useQueryClient: () => m.client,
    useQuery: () => ({ data: undefined }),
    // Runs onSuccess/onError like react-query, so the real settle path is exercised.
    useMutation: (o: { mutationFn: (v: unknown) => Promise<unknown>; onSuccess?: (r: unknown, v: unknown) => unknown; onError?: (e: unknown) => unknown }) => {
      const run = (v: unknown) => o.mutationFn(v).then(
        async (r) => { await o.onSuccess?.(r, v); return r; },
        (e) => { o.onError?.(e); throw e; },
      );
      return {
        mutate: (v: unknown) => { m.pending.push(run(v).catch(() => {})); },
        mutateAsync: run,
      };
    },
  };
});
vi.mock("@/app/actions/money", () => ({
  createBill: vi.fn(), createSubscription: vi.fn(), deleteBill: m.deleteBill, deleteSubscription: vi.fn(), fetchMoney: vi.fn(),
  undoBillPaid: m.undoBillPaid, undoDeleteBill: m.undoDeleteBill, undoDeleteSubscription: vi.fn(), skipBillOnce: m.skipBillOnce, editBill: m.editBill, editSubscription: vi.fn(),
  markBillPaid: m.markBillPaid, recordExpense: m.recordExpense,
}));
vi.mock("../store", () => ({ useFern: () => ({ toast: m.toast, requestRefresh: vi.fn() }) }));
vi.mock("./account", () => ({ useAccountDay: () => ({ userId: "u", today: "2026-12-16" }) }));

import { qk } from "@/components/query-keys";
import { useMoney } from "./money";

const base: MoneyOverview = {
  month: "2026-12", today: "2026-12-16", spentCents: 0,
  byCategory: { HOUSING: 0, FOOD: 0, TRANSPORT: 0, FUN: 0, HEALTH: 0, OTHER: 0 },
  monthlySubscriptionCents: 0, transactions: [],
  bills: [{ id: "b1", name: "Rent", category: "HOUSING", amountCents: 50000, dueDate: "2026-12-20", paidAt: null, paidCents: null, repeat: "NONE", anchorDay: null, amountVaries: false }],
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

  it("refetches money once, after every pending write has settled", async () => {
    const { client } = setup();
    const spy = vi.spyOn(client, "invalidateQueries");
    const pay = deferred();
    const spend = deferred();
    m.markBillPaid.mockReturnValue(pay.promise);
    m.recordExpense.mockReturnValue(spend.promise);
    const hook = useMoney();
    hook.pay("b1");
    const added = hook.addExpense("coffee 4.50");
    await tick();
    pay.resolve({ status: "paid" });
    await tick();
    await tick();
    // The expense is still pending: a refetch now would overwrite its patch.
    const moneyReloads = () => spy.mock.calls.filter(([f]) => f?.queryKey?.[0] === "money");
    expect(moneyReloads()).toEqual([]);
    spend.resolve({});
    expect(await added).toBe(true);
    await Promise.all(m.pending);
    expect(moneyReloads()).toEqual([[{ queryKey: ["money", "u"] }]]);
  });

  const settle = async () => { while (m.pending.length) await Promise.all(m.pending.splice(0)); };
  const undoOf = () => { const [text, undo] = m.toast.mock.calls.at(-1)!; return { text, undo: undo as () => void }; };

  it("says when the next bill is due, and Undo marks the bill unpaid", async () => {
    const { data } = setup();
    m.markBillPaid.mockResolvedValue({ status: "paid", nextId: "b2", nextDue: "2027-01-20" });
    m.undoBillPaid.mockResolvedValue({ status: "unpaid" });
    useMoney().pay("b1", 51000);
    await settle();
    expect(m.markBillPaid).toHaveBeenCalledWith("b1", 51000);
    expect(data().bills[0]).toMatchObject({ paidCents: 51000 });
    expect(undoOf().text).toBe("Rent paid. Next one is due Jan 20.");
    undoOf().undo();
    await settle();
    expect(m.undoBillPaid).toHaveBeenCalledWith("b1");
    expect(data().bills[0]).toMatchObject({ paidAt: null, paidCents: null });
  });

  it("keeps a bill paid when marking it unpaid is refused or fails", async () => {
    const { data, client } = setup();
    client.setQueryData(key, { ...base, bills: [{ ...base.bills[0], paidAt: "2026-12-10T00:00:00.000Z", paidCents: 50000 }] });
    m.undoBillPaid.mockResolvedValue({ status: "newer_paid" });
    useMoney().unpay("b1");
    await settle();
    expect(data().bills[0].paidAt).not.toBeNull();
    expect(m.toast).toHaveBeenLastCalledWith("Mark the newer payment unpaid first.");
    m.undoBillPaid.mockRejectedValue(new Error("offline"));
    useMoney().unpay("b1");
    await settle();
    expect(data().bills[0].paidAt).not.toBeNull();
  });

  it("offers Undo after removing and skipping", async () => {
    setup();
    m.deleteBill.mockResolvedValue(true); m.undoDeleteBill.mockResolvedValue(true);
    expect(await useMoney().remove({ kind: "bill", id: "b1", name: "Rent" })).toBe(true);
    expect(undoOf().text).toBe("Rent removed");
    undoOf().undo(); await settle();
    expect(m.undoDeleteBill).toHaveBeenCalledWith("b1");

    m.skipBillOnce.mockResolvedValue({ dueDate: "2027-01-31" }); m.editBill.mockResolvedValue(undefined);
    const old = { name: "Rent", category: "HOUSING" as const, amountCents: 50000, dueDate: "2026-12-31", repeat: "MONTHLY" as const, amountVaries: false };
    await useMoney().skip("b1", old, 31);
    expect(undoOf().text).toBe("Rent skipped. Next one is due Jan 31.");
    undoOf().undo(); await settle();
    expect(m.editBill).toHaveBeenCalledWith("b1", old, 31);
    // A new message, so the old Undo button leaves the screen and cannot run twice.
    await vi.waitFor(() => expect(m.toast).toHaveBeenLastCalledWith("Rent is due Dec 31 again."));
  });

  it("takes the Undo button away as soon as it is pressed, before the server answers", async () => {
    setup();
    m.markBillPaid.mockResolvedValue({ status: "paid", nextId: null, nextDue: null });
    const back = deferred();
    m.undoBillPaid.mockReturnValue(back.promise);
    useMoney().pay("b1");
    await settle();
    undoOf().undo();
    expect(m.toast).toHaveBeenLastCalledWith("Undoing…");
    back.resolve({ status: "unpaid" });
    await settle();
    expect(m.toast).toHaveBeenLastCalledWith("Marked unpaid");
  });

  it("reloads reminders after paying and after marking unpaid, because the next bill has its own", async () => {
    const { client } = setup();
    const spy = vi.spyOn(client, "invalidateQueries");
    m.markBillPaid.mockResolvedValue({ status: "paid", nextId: "b2", nextDue: "2027-01-20" });
    m.undoBillPaid.mockResolvedValue({ status: "unpaid" });
    const reloads = () => spy.mock.calls.filter(([f]) => JSON.stringify(f?.queryKey) === JSON.stringify(qk.reminders("u"))).length;
    useMoney().pay("b1");
    await settle();
    expect(reloads()).toBe(1);
    undoOf().undo();
    await settle();
    expect(reloads()).toBe(2);
  });

  it("does not claim to have removed a bill that was already paid or removed elsewhere", async () => {
    setup();
    m.deleteBill.mockResolvedValue(false);
    await useMoney().remove({ kind: "bill", id: "b1", name: "Rent" });
    expect(m.toast).toHaveBeenLastCalledWith("Rent was already paid or removed.");
  });
});
