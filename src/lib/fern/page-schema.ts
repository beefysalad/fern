import { BlockNoteSchema, createHeadingBlockSpec, defaultBlockSpecs } from "@blocknote/core";

// Only the blocks a page may hold. Images, video, audio and files are left out until uploads exist.
const { image: _image, video: _video, audio: _audio, file: _file, ...blockSpecs } = defaultBlockSpecs;
void _image; void _video; void _audio; void _file;

/** Pages keep headings to three levels, so the toolbar, shortcuts, "####" typing and paste stop at three as well. */
export const pageSchema = BlockNoteSchema.create({ blockSpecs: { ...blockSpecs, heading: createHeadingBlockSpec({ levels: [1, 2, 3] }) } });
