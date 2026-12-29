import type { JSONContent } from "@tiptap/core";

/** A Tiptap / ProseMirror document. Stored as JSONB — never raw HTML. */
export type RichTextDoc = JSONContent;

export const EMPTY_DOC: RichTextDoc = { type: "doc", content: [] };

/**
 * A deep, plain-object copy of a document.
 *
 * ProseMirror keeps node attributes in null-prototype objects, so Tiptap's
 * `getJSON()` is not plain JSON. React refuses to send such objects to a Server
 * Function (they arrive as unusable client references), which breaks saving any
 * document that contains an image. Always run editor output through this before
 * it can reach a server action.
 */
export function toPlainDoc(doc: RichTextDoc): RichTextDoc {
  return JSON.parse(JSON.stringify(doc)) as RichTextDoc;
}

export function isRichTextDoc(value: unknown): value is RichTextDoc {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as { type?: unknown }).type === "doc"
  );
}

const FILE_PATH =
  /^\/api\/files\/[^/]+\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/**
 * Ids of the uploaded files a document embeds, in order and de-duplicated.
 *
 * Uploads are stored in the JSON as the stable path `/api/files/{slug}/{id}`,
 * so this is how a task or comment learns which attachments belong to it.
 * Only paths of that exact shape count; external image URLs are ignored.
 */
export function extractAttachmentIds(
  doc: RichTextDoc | null | undefined,
): string[] {
  const found: string[] = [];
  const seen = new Set<string>();

  function walk(node: RichTextDoc | null | undefined) {
    if (!node) return;
    if (node.type === "image") {
      const src = (node.attrs as { src?: unknown } | undefined)?.src;
      const match = typeof src === "string" ? FILE_PATH.exec(src) : null;
      const id = match?.[1]?.toLowerCase();
      if (id && !seen.has(id)) {
        seen.add(id);
        found.push(id);
      }
    }
    if (Array.isArray(node.content))
      for (const child of node.content) walk(child);
  }

  walk(doc);
  return found;
}

/** True when a document has no text and no images (only blank paragraphs). */
export function isEmptyDoc(doc: RichTextDoc | null | undefined): boolean {
  function hasContent(node: RichTextDoc | null | undefined): boolean {
    if (!node) return false;
    if (node.type === "image") return true;
    if (node.type === "text") return (node.text ?? "").trim().length > 0;
    return Array.isArray(node.content) && node.content.some(hasContent);
  }
  return !hasContent(doc);
}
