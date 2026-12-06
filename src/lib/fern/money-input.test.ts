import { describe, expect, it } from "vitest";
import { parseExpenseInput } from "./money-input";
import { expenseDayLabel } from "./money-ui";

describe("expense quick capture", () => {
  it("converts decimal text to exact integer cents", () => {
    expect(parseExpenseInput("coffee 4.50", "2026-03-08")).toEqual({ name: "Coffee", category: "FOOD", amountCents: 450, occurredOn: "2026-03-08" });
    expect(parseExpenseInput("Lunch $1.01", "2026-03-08")?.amountCents).toBe(101);
    expect(parseExpenseInput("coffee 0.29", "2026-03-08")?.amountCents).toBe(29);
  });
  it.each(["coffee -4.50", "coffee 4.500", "coffee 0", "coffee 999999999999", "coffee"])("rejects invalid quick amount %s", (raw) => {
    expect(parseExpenseInput(raw, "2026-03-08")).toBeNull();
  });
  it("formats transport days without applying the machine's local time zone", () => {
    expect(expenseDayLabel("2026-03-08", "2026-03-08")).toBe("Today");
    expect(expenseDayLabel("2026-03-07", "2026-03-08")).toBe("Yesterday");
    expect(expenseDayLabel("2026-03-01", "2026-03-08")).toBe("Mar 1");
  });
});
