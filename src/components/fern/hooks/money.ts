"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createBill, createSubscription, deleteBill, deleteSubscription, editBill, editSubscription, fetchMoney, markBillPaid, recordExpense, skipBillOnce, undoBillPaid, undoDeleteBill, undoDeleteSubscription } from "@/app/actions/money";
import { createPendingGroup, invalidateWhenIdle, runOptimistic } from "@/components/optimistic";
import { qk } from "@/components/query-keys";
import { parseExpenseInput, type BillInput, type SubscriptionInput } from "@/lib/fern/money-input";
import { addExpenseTx, dropTx, setPayment, type Payment } from "@/lib/fern/money-optimistic";
import { createLedger } from "@/lib/fern/optimistic-ledger";
import type { MoneyOverview } from "@/server/money";
import { dateLabel, moneyForView, summarize } from "@/lib/fern/money-ui";
import { usd } from "@/lib/fern/utils";
import { useFern } from "../store";
import { useAccountDay } from "./account";

const paidLedger = createLedger<Payment>();
const txLedger = createLedger<boolean>();
/** Pay and expense patch one cache, so a refetch waits for both. */
const moneyGroup = createPendingGroup();

const empty = { spent: 0, subscriptionTotal: 0, tx: [], bills: [], subs: [], paid: [], commitments: [], ...summarize([], [], "1970-01-01") } as ReturnType<typeof moneyForView>;

/** The server said no and changed nothing. The message is for the person. */
class Refused extends Error {}
const why = (e: unknown, otherwise: string) => (e instanceof Refused ? e.message : otherwise);
const CHANGED = (name: string) => `${name} changed somewhere else. Check it, then try again.`;

/** `on` is false while the page is switched off: then nothing is read. */
export function useMoney(on = true) {
  const { userId, today } = useAccountDay();
  const { toast, requestRefresh } = useFern();
  const month = today?.slice(0, 7) ?? "";
  const client = useQueryClient();
  const key = [...qk.money(userId, month), today];
  const query = useQuery({ queryKey: key, queryFn: () => fetchMoney(month), enabled: on && !!userId && !!today });
  const moneyKey = ["money", userId] as const;
  /** The next bill brings its own copy of the reminders, and goes away with them. */
  const reloadReminders = () => void client.invalidateQueries({ queryKey: qk.reminders(userId) });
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
  /** Paying and taking it back write the same fields of one bill, so they share a ledger. */
  const setPaid = <R,>(billId: string, to: () => Payment, send: () => Promise<R>) =>
    runOptimistic<MoneyOverview, Payment, R>({
      client, ledger: paidLedger, group: moneyGroup, invalidate: moneyKey, queryKey: key, itemKey: `${userId}:${billId}`,
      read: (d) => { const b = d.bills.find((x) => x.id === billId); return b && { paidAt: b.paidAt, paidCents: b.paidCents }; },
      write: (d, v) => setPayment(d, billId, v),
      apply: to,
      send,
    });
  /** The button goes away when it is pressed, not when the server answers, so a second press cannot undo something else. */
  const toastUndo = (text: string, undo: () => void) => toast(text, () => { toast("Undoing…"); undo(); });
  const cachedBill = (billId: string) => client.getQueryData<MoneyOverview>(key)?.bills.find((b) => b.id === billId);
  const unpayment = useMutation({
    mutationFn: ({ billId, paymentId }: { billId: string; paymentId?: string }) => {
      const name = cachedBill(billId)?.name ?? "The bill";
      return setPaid(billId, () => ({ paidAt: null, paidCents: null }), async () => {
        const { status } = await undoBillPaid(billId, paymentId);
        if (status === "newer_paid") throw new Refused("Mark the newer payment unpaid first.");
        if (status === "next_changed") throw new Refused(`You changed the next ${name} bill. Remove that one first, then mark this one unpaid.`);
        if (status === "paid_again") throw new Refused(`${name} was paid again since then, so nothing was undone.`);
      });
    },
    onSuccess: () => { requestRefresh(); reloadReminders(); toast("Marked unpaid"); },
    onError: (e) => toast(why(e, "Could not mark it unpaid. Please try again.")),
  });
  const payment = useMutation({
    mutationFn: async ({ billId, amountCents }: { billId: string; amountCents?: number }) => {
      const bill = cachedBill(billId);
      if (!bill) throw new Error("Bill not on screen");
      const { name, dueDate } = bill, paidAt = new Date().toISOString();
      const result = await setPaid(billId, () => ({ paidAt, paidCents: amountCents ?? null }), async () => {
        const answer = await markBillPaid(billId, dueDate, amountCents);
        if (answer.status === "changed") throw new Refused(CHANGED(name));
        if (answer.status === "needs_amount") throw new Refused(`The amount of ${name} changes each time now. Press Mark paid again to enter it.`);
        return answer;
      });
      return { name, ...result };
    },
    onSuccess: ({ status, name, nextDue, paymentId }, { billId }) => {
      requestRefresh(); // the bill may have completed a linked task, which the page state reloads from the server
      reloadReminders();
      if (status !== "paid") return toast("Bill already paid");
      toastUndo(`${name} paid.${nextDue ? ` Next one is due ${dateLabel(nextDue, today ?? nextDue)}.` : ""}`, () => unpayment.mutate({ billId, paymentId: paymentId ?? undefined }));
    },
    onError: (e) => toast(why(e, "Could not pay the bill. Please try again.")),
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
  type Item = { kind: "bill" | "renewal"; id: string; name: string };
  const restore = useMutation({
    mutationFn: async ({ kind, id }: Item) => { if (!(await (kind === "bill" ? undoDeleteBill(id) : undoDeleteSubscription(id)))) throw new Error("Not found"); },
    onSuccess: async (_, { name }) => { await refresh(); toast(name + " is back"); },
    onError: () => toast("Could not bring it back. Please try again."),
  });
  const removal = useMutation({
    mutationFn: ({ kind, id }: Item) => (kind === "bill" ? deleteBill(id) : deleteSubscription(id)),
    onSuccess: async (removed, item) => {
      await refresh();
      if (!removed) return toast(item.name + (item.kind === "bill" ? " was already paid or removed." : " was already removed."));
      toastUndo(item.name + " removed", () => restore.mutate(item));
    },
    onError: () => toast("Could not remove it. Please try again."),
  });
  /** Saves quietly: the caller says what happened, because it may still have reminders to save. */
  const billEdit = useMutation({
    mutationFn: ({ id, input, anchorDay }: { id: string; input: BillInput; anchorDay?: number }) => editBill(id, input, anchorDay),
    onSuccess: refresh,
    onError: () => toast("Could not save the bill. Please try again."),
  });
  const subscriptionEdit = useMutation({
    mutationFn: ({ id, input }: { id: string; input: SubscriptionInput }) => editSubscription(id, input),
    onSuccess: refresh,
    onError: () => toast("Could not save the subscription. Please try again."),
  });
  const skipping = useMutation({
    mutationFn: ({ id, was }: { id: string; was: BillInput; anchorDay?: number }) => skipBillOnce(id, was.dueDate),
    onSuccess: async ({ status, dueDate }, { id, was, anchorDay }) => {
      await refresh();
      if (status === "changed") return toast(CHANGED(was.name));
      toastUndo(`${was.name} skipped. Next one is due ${dateLabel(dueDate, today ?? dueDate)}.`, () => {
        void billEdit.mutateAsync({ id, input: was, anchorDay }).then(() => toast(`${was.name} is due ${dateLabel(was.dueDate, today ?? was.dueDate)} again.`), () => {});
      });
    },
    onError: () => toast("Could not skip it. Please try again."),
  });
  const worked = (done: Promise<unknown>) => done.then(() => true, () => false);
  const money = query.data && today ? moneyForView(query.data, today) : empty;
  return {
    ...query, money, today,
    addExpense: async (raw: string) => {
      if (!today) return false;
      const input = parseExpenseInput(raw, today);
      if (!input) { toast('Add an amount, for example "coffee 4.50"'); return false; }
      try { await expense.mutateAsync(input); return true; } catch { return false; }
    },
    /** `amountCents` is what was really paid, for a bill whose amount changes. */
    pay: (billId: string, amountCents?: number) => payment.mutate({ billId, amountCents }),
    unpay: (billId: string) => unpayment.mutate({ billId, paymentId: cachedBill(billId)?.paymentId ?? undefined }),
    addBill: async (input: Parameters<typeof createBill>[0]) => { try { return (await bill.mutateAsync(input)).id; } catch { return null; } },
    addSubscription: async (input: Parameters<typeof createSubscription>[0]) => { try { return (await subscription.mutateAsync(input)).id; } catch { return null; } },
    editBill: (id: string, input: BillInput, anchorDay?: number) => worked(billEdit.mutateAsync({ id, input, anchorDay })),
    editSubscription: (id: string, input: SubscriptionInput) => worked(subscriptionEdit.mutateAsync({ id, input })),
    /** `was` is the bill as it is now, so Undo can put the date back. */
    skip: (id: string, was: BillInput, anchorDay?: number) => worked(skipping.mutateAsync({ id, was, anchorDay })),
    remove: (item: Item) => worked(removal.mutateAsync(item)),
  };
}
