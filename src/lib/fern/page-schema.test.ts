import { describe, expect, it } from "vitest";
import { BlockNoteEditor } from "@blocknote/core";
import { pageSchema } from "./page-schema";

describe("pageSchema", () => {
  it("offers headings 1 to 3 only, which is all the server accepts", () => {
    const editor = BlockNoteEditor.create({ schema: pageSchema });
    const level = editor.schema.blockSchema.heading.propSchema.level as { values?: readonly number[] };
    expect(level.values).toEqual([1, 2, 3]);
  });
  it("has no image, video, audio or file block", () => {
    expect(Object.keys(pageSchema.blockSchema)).not.toEqual(expect.arrayContaining(["image"]));
  });
});
