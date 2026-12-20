"use client";

import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ackReminderAction, fetchReminders, readAllRemindersAction, saveReminders } from "@/app/actions/reminders";
import { qk } from "@/components/query-keys";
import { buildTargets } from "@/lib/fern/reminder-targets";
import { dueReminders, snoozeUntil, type ReminderAck, type ReminderItem, type ReminderRule, type RemindType, type ReminderSetting } from "@/lib/fern/reminders";
import { useFern } from "../store";
import { useAccountDay } from "./account";
import { useHabits } from "./habits";
import { useMoney } from "./money";

type Data = { rules: ReminderRule[]; acks: ReminderAck[] };

/** Just the saved rules and a way to change them. Light enough for the dialogs that edit one item's reminders. */
export function useReminderRules() {
  const { userId } = useAccountDay();
  const { toast } = useFern();
  const client = useQueryClient();
  const key = qk.reminders(userId);
  const query = useQuery({ queryKey: key, queryFn: fetchReminders, enabled: !!userId, refetchInterval: 5 * 60_000 });
  const data: Data = query.data ?? { rules: [], acks: [] };
  const settle = () => client.invalidateQueries({ queryKey: key });
  const save = useMutation({
    mutationFn: ({ type, id, setting, dated }: { type: RemindType; id: string; setting: ReminderSetting; dated: boolean; quiet?: boolean }) => saveReminders({ target: { type, id }, setting, dated }),
    onSuccess: settle,
    onError: (_, { quiet }) => {
      if (!quiet) toast("Saved, but the reminder could not be set. Open it again to retry.");
    },
  });
  return {
    key, data, client, settle, toast, loaded: query.isSuccess,
    rulesFor: (type: RemindType, id: string) => data.rules.filter((r) => r.type === type && r.targetId === id),
    /** Resolves after the server has the new setting. Safe to call for an item that was only just created. `quiet` leaves telling the person to the caller. */
    saveFor: async (type: RemindType, id: string, setting: ReminderSetting, dated: boolean, quiet = false) => { try { await save.mutateAsync({ type, id, setting, dated, quiet }); return true; } catch { return false; } },
  };
}

/** Every reminder rule, the targets they point at, and what is firing now. One place for the bell and Today. */
export function useReminders() {
  const { today, now } = useAccountDay();
  const { s } = useFern();
  const { money } = useMoney();
  const { habits } = useHabits();
  const { key, data, client, settle, toast, rulesFor, saveFor } = useReminderRules();

  const targets = useMemo(
    () => (today ? buildTargets(today, { tasks: s.tasks, events: s.events, bills: money.bills, subs: money.subs, habits }) : []),
    [today, s.tasks, s.events, money.bills, money.subs, habits],
  );
  const items = useMemo(() => (now ? dueReminders(data.rules, targets, data.acks, now.wall) : []), [data.rules, data.acks, targets, now]);

  const patchAcks = (apply: (acks: ReminderAck[]) => ReminderAck[]) => client.setQueryData<Data>(key, (cur) => (cur ? { ...cur, acks: apply(cur.acks) } : cur));
  const upsert = (acks: ReminderAck[], next: ReminderAck) => [...acks.filter((a) => !(a.reminderId === next.reminderId && a.occurrenceOn === next.occurrenceOn)), next];
  const failed = () => { toast("Could not update the reminder. Please try again."); void settle(); };

  const ack = useMutation({
    mutationFn: ({ item, action }: { item: ReminderItem; action: "read" | "dismiss" | "snooze" }) =>
      ackReminderAction({ ruleId: item.ruleId, occurrenceOn: item.target.ymd, action, snoozedUntil: action === "snooze" && now ? snoozeUntil(item.fireAt, now.wall) : undefined }),
    onMutate: ({ item, action }) => {
      const snoozedUntil = action === "snooze" && now ? snoozeUntil(item.fireAt, now.wall) : null;
      patchAcks((acks) => upsert(acks, { reminderId: item.ruleId, occurrenceOn: item.target.ymd, read: action !== "snooze", dismissed: action === "dismiss", snoozedUntil }));
    },
    onSuccess: (_, { action }) => { if (action === "snooze") toast("Snoozed for 1 hour"); },
    onError: failed,
    onSettled: settle,
  });
  const readAll = useMutation({
    mutationFn: (list: ReminderItem[]) => readAllRemindersAction(list.map((i) => ({ ruleId: i.ruleId, occurrenceOn: i.target.ymd }))),
    onMutate: (list) => patchAcks((acks) => list.reduce((cur, i) => upsert(cur, { reminderId: i.ruleId, occurrenceOn: i.target.ymd, read: true, dismissed: cur.find((a) => a.reminderId === i.ruleId && a.occurrenceOn === i.target.ymd)?.dismissed ?? false, snoozedUntil: null }), acks)),
    onError: failed,
    onSettled: settle,
  });

  return {
    rules: data.rules, targets, items, now, today, rulesFor, saveFor,
    unread: items.filter((i) => i.state === "now" && i.unread),
    dismiss: (item: ReminderItem) => ack.mutate({ item, action: "dismiss" }),
    snooze: (item: ReminderItem) => ack.mutate({ item, action: "snooze" }),
    markRead: (item: ReminderItem) => ack.mutate({ item, action: "read" }),
    readAll: (list: ReminderItem[]) => readAll.mutate(list),
  };
}
