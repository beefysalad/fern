import { describe, expect, it } from "vitest";
import { pickRows } from "./pick-list";

const options = [{ value: 1, label: "FERN-1 Fix undo" }, { value: 2, label: "FERN-2 Sync" }, { value: 12, label: "FERN-12 Dark mode" }];
const values = (query: string, top: number[] = [], canAdd = false) => pickRows(options, query, top, canAdd).rows.map((row) => row.value);

describe("pickRows", () => {
  it("finds a ticket by its code or its title, in any case", () => {
    expect(values(" fern-12 ")).toEqual([12]);
    expect(values("SYNC")).toEqual([2]);
    expect(values("nope")).toEqual([]);
    expect(values("")).toEqual([1, 2, 12]);
  });

  it("puts what was chosen first", () => {
    expect(values("", [12])).toEqual([12, 1, 2]);
    expect(values("fern-1", [12])).toEqual([12, 1]);
  });

  it("offers to add a name only when that is possible and no option has it", () => {
    const labels = [{ value: "sync", label: "sync" }, { value: "mobile sync", label: "mobile sync" }];
    expect(pickRows(labels, " new one ", [], true)).toEqual({ rows: [], add: "new one" });
    expect(pickRows(labels, "mobile", [], true)).toMatchObject({ rows: [{ value: "mobile sync" }], add: "mobile" });
    expect(pickRows(labels, "Sync", [], true).add).toBeNull();
    expect(pickRows(labels, " ", [], true).add).toBeNull();
    expect(pickRows(labels, "new one", [], false).add).toBeNull();
  });
});
