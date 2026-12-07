"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { createBill, createSubscription, deleteBill, deleteSubscription, fetchMoney, markBillPaid, recordExpense } from "@/app/actions/money";
import { qk } from "@/components/query-keys";
import { parseExpenseInput } from "@/lib/fern/money-input";
import { moneyForView, summarize } from "@/lib/fern/money-ui";
import { usd } from "@/lib/fern/utils";
import { useFern } from "../store";
import { useAccountDay } from "./account";

const empty = { spent: 0, subscriptionTotal: 0, tx: [], bills: [], subs: [], commitments: [], ...summarize([], [], "1970-01-01") } as ReturnType<typeof moneyForView>;

export function useMoney() {
  const { userId, today } = useAccountDay();
  const { toast } = useFern();
  const month = today?.slice(0, 7) ?? "";
  const client = useQueryClient();
  const router = useRouter();
  const query = useQuery({ queryKey: [...qk.money(userId, month), today], queryFn: () => fetchMoney(month), enabled: !!userId && !!today });
  const refresh = () => client.invalidateQueries({ queryKey: ["money", userId] });
  const expense = useMutation({
    mutationFn: recordExpense,
    onSuccess: async (_, input) => { await refresh(); toast("Added " + usd(input.amountCents / 100) + " to " + input.category[0] + input.category.slice(1).toLowerCase()); },
    onError: () => toast("Could not save the expense. Please try again."),
  });
  const payment = useMutation({
    mutationFn: markBillPaid,
    onSuccess: async (result) => {
      await Promise.all([refresh(), client.invalidateQueries({ queryKey: qk.tasks(userId) })]);
      router.refresh(); // the bill may have completed a linked task, which the page state reloads from the server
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
    addBill: async (input: Parameters<typeof createBill>[0]) => { try { await bill.mutateAsync(input); return true; } catch { return false; } },
    addSubscription: async (input: Parameters<typeof createSubscription>[0]) => { try { await subscription.mutateAsync(input); return true; } catch { return false; } },
    remove: removal.mutate,
  };
}
