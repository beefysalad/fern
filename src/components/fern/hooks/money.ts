"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createBill, createSubscription, deleteBill, deleteSubscription, fetchMoney, markBillPaid, recordExpense } from "@/app/actions/money";
import { createPendingGroup, invalidateWhenIdle, runOptimistic } from "@/components/optimistic";
import { qk } from "@/components/query-keys";
import { parseExpenseInput } from "@/lib/fern/money-input";
import { addExpenseTx, dropTx, markPaid } from "@/lib/fern/money-optimistic";
import { createLedger } from "@/lib/fern/optimistic-ledger";
import type { MoneyOverview } from "@/server/money";
import { moneyForView, summarize } from "@/lib/fern/money-ui";
import { usd } from "@/lib/fern/utils";
import { useFern } from "../store";
import { useAccountDay } from "./account";

const paidLedger = createLedger<string | null>();
const txLedger = createLedger<boolean>();
/** Pay and expense patch one cache, so a refetch waits for both. */
const moneyGroup = createPendingGroup();

const empty = { spent: 0, subscriptionTotal: 0, tx: [], bills: [], subs: [], commitments: [], ...summarize([], [], "1970-01-01") } as ReturnType<typeof moneyForView>;

/** `on` is false while the page is switched off: then nothing is read. */
export function useMoney(on = true) {
  const { userId, today } = useAccountDay();
  const { toast, requestRefresh } = useFern();
  const month = today?.slice(0, 7) ?? "";
  const client = useQueryClient();
  const key = [...qk.money(userId, month), today];
  const query = useQuery({ queryKey: key, queryFn: () => fetchMoney(month), enabled: on && !!userId && !!today });
  const moneyKey = ["money", userId] as const;
  const refresh = () => invalidateWhenIdle(client, moneyGroup, moneyKey);
  const expense = useMutation({
    mutationFn: (input: Parameters<typeof recordExpense>[0]) => {
      const tempId = crypto.randomUUID();
      return runOptimistic<MoneyOverview, boolean, Awaited<ReturnType<typeof recordExpense>>>({
        client, ledger: txLedger, group: moneyGroup, invalidate: moneyKey, queryKey: key, itemKey: "tx:" + tempId,
        read: () => false,
        write: (d, present) => (present ? addExpenseTx(d, input, tempId) : dropTx(d, tempId)),
        apply: () => true,
        send: () => recordExpense(input),
      });
    },
    onSuccess: (_, input) => { toast("Added " + usd(input.amountCents / 100) + " to " + input.category[0] + input.category.slice(1).toLowerCase()); },
    onError: () => toast("Could not save the expense. Please try again."),
  });
  const payment = useMutation({
    mutationFn: (billId: string) =>
      runOptimistic<MoneyOverview, string | null, Awaited<ReturnType<typeof markBillPaid>>>({
        client, ledger: paidLedger, group: moneyGroup, invalidate: moneyKey, queryKey: key, itemKey: `${userId}:${billId}`,
        read: (d) => { const b = d.bills.find((x) => x.id === billId); return b ? b.paidAt : undefined; },
        write: (d, paidAt) => (paidAt ? markPaid(d, billId, new Date(paidAt)) : { ...d, bills: d.bills.map((b) => (b.id === billId ? { ...b, paidAt } : b)) }),
        apply: (v) => v ?? new Date().toISOString(),
        send: () => markBillPaid(billId),
      }),
    onSuccess: (result) => {
      requestRefresh(); // the bill may have completed a linked task, which the page state reloads from the server
      toast(result.status === "paid" ? "Bill marked as paid" : "Bill already paid");
    },
    onError: () => toast("Could not pay the bill. Please try again."),
  });
  const bill = useMutation({
    mutationFn: createBill,
    onSuccess: async (_, input) => { await refresh(); toast("Added " + input.name + " to your bills"); },
    onError: () => toast("Could not save the bill. Please try again."),
  });
  const subscription = useMutation({
    mutationFn: createSubscription,
    onSuccess: async (_, input) => { await refresh(); toast("Added " + input.name + " to your subscriptions"); },
    onError: () => toast("Could not save the subscription. Please try again."),
  });
  const removal = useMutation({
    mutationFn: ({ kind, id }: { kind: "bill" | "renewal"; id: string }) => (kind === "bill" ? deleteBill(id) : deleteSubscription(id)),
    onSuccess: async () => { await refresh(); toast("Removed"); },
    onError: () => toast("Could not remove it. Please try again."),
  });
  const money = query.data && today ? moneyForView(query.data, today) : empty;
  return {
    ...query, money, today,
    addExpense: async (raw: string) => {
      if (!today) return false;
      const input = parseExpenseInput(raw, today);
      if (!input) { toast('Add an amount, for example "coffee 4.50"'); return false; }
      try { await expense.mutateAsync(input); return true; } catch { return false; }
    },
    pay: payment.mutate,
    addBill: async (input: Parameters<typeof createBill>[0]) => { try { return (await bill.mutateAsync(input)).id; } catch { return null; } },
    addSubscription: async (input: Parameters<typeof createSubscription>[0]) => { try { return (await subscription.mutateAsync(input)).id; } catch { return null; } },
    remove: removal.mutate,
  };
}
