export type FlowGateKind = "start" | "finish" | "discard";

export type FlowGate = {
  /** Synchronous: false while any start, finish or discard is in flight. Take it before any await. */
  tryBegin(kind: FlowGateKind): boolean;
  end(): void;
  busy(): boolean;
  subscribe(cb: () => void): () => void;
};

export function createFlowGate(): FlowGate {
  let held = false;
  const subs = new Set<() => void>();
  const notify = () => subs.forEach((cb) => cb());
  return {
    tryBegin() {
      if (held) return false;
      held = true;
      notify();
      return true;
    },
    end() {
      if (!held) return;
      held = false;
      notify();
    },
    busy: () => held,
    subscribe(cb) {
      subs.add(cb);
      return () => { subs.delete(cb); };
    },
  };
}
