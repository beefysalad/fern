import { afterEach, describe, expect, it, vi } from "vitest";
import { onRenameRequest, requestRename } from "./page-rename";

describe("page rename requests", () => {
  const target = new EventTarget();
  vi.stubGlobal("window", target);
  afterEach(() => vi.clearAllMocks());

  it("focuses the open page every time Rename is asked, and only that page", () => {
    const mine = vi.fn(), other = vi.fn();
    const offMine = onRenameRequest("a", mine);
    const offOther = onRenameRequest("b", other);
    requestRename("a");
    requestRename("a");
    expect(mine).toHaveBeenCalledTimes(2);
    expect(other).not.toHaveBeenCalled();
    offMine();
    offOther();
    requestRename("a");
    expect(mine).toHaveBeenCalledTimes(2);
  });
});
