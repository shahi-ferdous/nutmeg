import type { RichTextDoc } from "./richtext";

/**
 * A small Markdown subset to a rich-text document, for text that arrives from
 * other tools (MCP). Supports headings, bullet and numbered lists, fenced code,
 * paragraphs, **bold**, `code` and [links](https://…). Links are limited to
 * http(s) and mailto. Anything else is kept as plain text.
 */

const INLINE =
  /(\*\*[^*\n]+\*\*)|(`[^`\n]+`)|(\[[^\]\n]+\]\((?:https?:\/\/|mailto:)[^)\s]+\))|(https?:\/\/[^\s<>"')\]]+)/g;

function inline(text: string): RichTextDoc[] {
  const nodes: RichTextDoc[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    const index = m.index ?? 0;
    if (index > last)
      nodes.push({ type: "text", text: text.slice(last, index) });
    const raw = m[0];
    if (m[1]) {
      nodes.push({
        type: "text",
        text: raw.slice(2, -2),
        marks: [{ type: "bold" }],
      });
    } else if (m[2]) {
      nodes.push({
        type: "text",
        text: raw.slice(1, -1),
        marks: [{ type: "code" }],
      });
    } else if (m[3]) {
      const split = raw.indexOf("](");
      nodes.push({
        type: "text",
        text: raw.slice(1, split),
        marks: [{ type: "link", attrs: { href: raw.slice(split + 2, -1) } }],
      });
    } else {
      const url = raw.replace(/[.,;:!?]+$/, "");
      nodes.push({
        type: "text",
        text: url,
        marks: [{ type: "link", attrs: { href: url } }],
      });
      last = index + url.length;
      continue;
    }
    last = index + raw.length;
  }
  if (last < text.length) nodes.push({ type: "text", text: text.slice(last) });
  return nodes.filter((n) => n.text !== "");
}

const para = (text: string): RichTextDoc => ({
  type: "paragraph",
  content: inline(text),
});

export function markdownToDoc(markdown: string): RichTextDoc {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const content: RichTextDoc[] = [];
  let paragraph: string[] = [];
  let list: { type: "bulletList" | "orderedList"; items: string[] } | null =
    null;

  const flushParagraph = () => {
    if (paragraph.length) content.push(para(paragraph.join(" ")));
    paragraph = [];
  };
  const flushList = () => {
    if (!list) return;
    content.push({
      type: list.type,
      content: list.items.map((item) => ({
        type: "listItem",
        content: [para(item)],
      })),
    });
    list = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (/^\s*```/.test(line)) {
      flushParagraph();
      flushList();
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i]))
        code.push(lines[i++]);
      content.push({
        type: "codeBlock",
        content: code.length
          ? [{ type: "text", text: code.join("\n") }]
          : undefined,
      });
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      content.push({
        type: "heading",
        attrs: { level: heading[1].length },
        content: inline(heading[2].trim()),
      });
      continue;
    }
    const bullet = /^\s*[-*+]\s+(.+)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    if (bullet || numbered) {
      flushParagraph();
      const type = bullet ? "bulletList" : "orderedList";
      if (list && list.type !== type) flushList();
      list ??= { type, items: [] };
      list.items.push((bullet ?? numbered)![1].trim());
      continue;
    }
    flushList();
    paragraph.push(line.trim());
  }
  flushParagraph();
  flushList();

  return { type: "doc", content };
}
