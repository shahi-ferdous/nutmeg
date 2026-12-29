import { describe, expect, it } from "vitest";
import {
  autoMapColumns,
  cellToString,
  mapRows,
  parseDueCell,
} from "@/lib/import-sheet";

const ctx = {
  members: [{ userId: "u1", name: "Ann Lee", email: "ann@x.io" }],
  taskTypes: [{ id: "t1", name: "Bug" }],
  statuses: [
    { id: "s1", name: "To do" },
    { id: "s2", name: "Done" },
  ],
  defaults: { statusId: "s1", assigneeId: null, taskTypeId: null },
};

describe("import helpers", () => {
  it("auto-maps common headers", () => {
    const m = autoMapColumns([
      "Summary",
      "Details",
      "Owner",
      "Deadline",
      "Extra",
    ]);
    expect(m).toMatchObject({
      title: 0,
      description: 1,
      assignee: 2,
      due: 3,
      type: null,
    });
  });

  it("formats cell values", () => {
    expect(cellToString(new Date(2026, 1, 3))).toBe("2026-02-03");
    expect(cellToString(null)).toBe("");
    expect(cellToString(42)).toBe("42");
  });

  it("rejects impossible ISO dates", () => {
    expect(parseDueCell("2026-02-31")).toBeNull();
    expect(parseDueCell("2026-02-10")?.getDate()).toBe(10);
  });

  it("maps rows with warnings and errors", () => {
    const mapping = autoMapColumns([
      "Title",
      "Type",
      "Assignee",
      "Status",
      "Due date",
      "Link",
    ]);
    const rows = mapRows(
      [
        ["Fix login", "Bug", "ann@x.io", "Done", "2026-03-01", "https://a.dev"],
        ["Odd one", "Nope", "Zed", "Later", "soon-ish", ""],
        ["", "Bug", "", "", "", ""],
        ["", "", "", "", "", ""],
      ],
      mapping,
      ctx,
    );
    expect(rows[0].item).toMatchObject({
      taskTypeId: "t1",
      assigneeId: "u1",
      statusId: "s2",
    });
    expect(rows[0].warnings).toEqual([]);
    expect(rows[1].item?.statusId).toBe("s1");
    expect(rows[1].warnings).toHaveLength(4);
    expect(rows[2].error).toBe("Missing title");
    expect(rows[3].error).toBe("Empty row");
    expect(rows[0].rowNumber).toBe(2);
  });
});
