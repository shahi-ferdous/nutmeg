import type { JSONContent } from "@tiptap/core";

/** A Tiptap / ProseMirror document. Stored as JSONB — never raw HTML. */
export type RichTextDoc = JSONContent;

export const EMPTY_DOC: RichTextDoc = { type: "doc", content: [] };

export function isRichTextDoc(value: unknown): value is RichTextDoc {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { type?: unknown }).type === "doc"
  );
}
