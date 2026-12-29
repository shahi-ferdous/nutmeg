import { describe, expect, it } from "vitest";
import { buildDescription, parseCapture, parseDueWord } from "@/lib/capture";

const now = new Date(2026, 0, 7, 10, 0); // Wed 7 Jan 2026
const ctx = {
  now,
  members: [
    { userId: "u1", name: "Priya Shah" },
    { userId: "u2", name: "Priyanka Rao" },
    { userId: "u3", name: "Tom Lee" },
  ],
  taskTypes: [
    { id: "t-bug", name: "Bug" },
    { id: "t-feat", name: "Feature" },
  ],
};

describe("parseCapture", () => {
  it("uses the first line as the title and the rest as details", () => {
    const r = parseCapture(
      "Checkout button dead\nSteps: click pay\nNothing happens",
      ctx,
    );
    expect(r.title).toBe("Checkout button dead");
    expect(r.detailLines).toEqual(["Steps: click pay", "Nothing happens"]);
  });

  it("strips list markers", () => {
    expect(parseCapture("- 1. no\n", ctx).title).toBe("1. no");
    expect(parseCapture("3) Fix logo", ctx).title).toBe("Fix logo");
  });

  it("reads a type prefix only when it names a type", () => {
    expect(parseCapture("Bug: crash on save", ctx)).toMatchObject({
      title: "crash on save",
      taskTypeId: "t-bug",
    });
    const other = parseCapture("Note: remember this", ctx);
    expect(other.taskTypeId).toBeNull();
    expect(other.title).toBe("Note: remember this");
  });

  it("resolves a unique @mention and ignores ambiguous ones", () => {
    expect(parseCapture("Fix it @tom", ctx)).toMatchObject({
      title: "Fix it",
      assigneeId: "u3",
    });
    const ambiguous = parseCapture("Fix it @priya", ctx);
    expect(ambiguous.assigneeId).toBeNull();
    expect(ambiguous.title).toBe("Fix it @priya");
  });

  it("leaves an unknown @mention in the text", () => {
    const r = parseCapture("Ping @nobody about it", ctx);
    expect(r.assigneeId).toBeNull();
    expect(r.title).toBe("Ping @nobody about it");
  });

  it("reads deadlines", () => {
    expect(parseCapture("Ship it due fri", ctx).deadline?.getDate()).toBe(9);
    expect(parseCapture("Ship it by tomorrow", ctx).deadline?.getDate()).toBe(
      8,
    );
    expect(
      parseCapture("Ship it due 2026-03-04", ctx).deadline?.getMonth(),
    ).toBe(2);
    const none = parseCapture("Ship it by yourself", ctx);
    expect(none.deadline).toBeNull();
    expect(none.title).toBe("Ship it by yourself");
  });

  it("truncates a very long line and keeps the full text", () => {
    const long = "word ".repeat(80).trim();
    const r = parseCapture(long, ctx);
    expect(r.title.length).toBeLessThanOrEqual(200);
    expect(r.title.endsWith("…")).toBe(true);
    expect(r.detailLines[0]).toBe(long);
  });

  it("titles a link-only note from the address", () => {
    const r = parseCapture("https://example.com/docs/page", ctx);
    expect(r.title).toBe("example.com/docs/page");
    expect(r.detailLines).toEqual(["https://example.com/docs/page"]);
  });

  it("returns an empty title for empty text", () => {
    expect(parseCapture("  \n ", ctx).title).toBe("");
  });
});

describe("parseDueWord", () => {
  it("never returns today for a weekday name", () => {
    expect(parseDueWord("wednesday", now)?.getDate()).toBe(14);
  });
});

describe("buildDescription", () => {
  it("links URLs and appends images", () => {
    const doc = buildDescription(
      ["see https://a.dev/x."],
      ["/api/files/w/abc"],
    );
    const text = doc?.content?.[0].content;
    expect(text?.[1].marks?.[0].attrs?.href).toBe("https://a.dev/x");
    expect(doc?.content?.[1].type).toBe("image");
  });
  it("is null when empty", () => {
    expect(buildDescription([], [])).toBeNull();
  });
});
