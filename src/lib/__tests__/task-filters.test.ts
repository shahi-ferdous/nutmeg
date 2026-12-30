import { describe, expect, it } from "vitest";
import {
  EMPTY_FILTER,
  NO_TYPE,
  UNASSIGNED,
  isFilterActive,
  matchesFilter,
  parseFilter,
  writeFilter,
} from "@/lib/task-filters";

const bug = { id: "t-bug" };
const feature = { id: "t-feature" };
const maya = { id: "u-maya" };
const leo = { id: "u-leo" };

const task = (
  taskType: { id: string } | null,
  assignee: { id: string } | null,
) => ({ taskType, assignee });

describe("matchesFilter", () => {
  it("shows everything with no filter", () => {
    expect(isFilterActive(EMPTY_FILTER)).toBe(false);
    expect(matchesFilter(task(null, null), EMPTY_FILTER)).toBe(true);
  });

  it("filters by type, including tasks without a type", () => {
    const f = { types: [bug.id, NO_TYPE], assignees: [] };
    expect(matchesFilter(task(bug, maya), f)).toBe(true);
    expect(matchesFilter(task(null, maya), f)).toBe(true);
    expect(matchesFilter(task(feature, maya), f)).toBe(false);
  });

  it("filters by assignee, including unassigned tasks", () => {
    const f = { types: [], assignees: [maya.id, UNASSIGNED] };
    expect(matchesFilter(task(bug, maya), f)).toBe(true);
    expect(matchesFilter(task(bug, null), f)).toBe(true);
    expect(matchesFilter(task(bug, leo), f)).toBe(false);
  });

  it("needs both groups to match when both are set", () => {
    const f = { types: [bug.id], assignees: [maya.id] };
    expect(matchesFilter(task(bug, maya), f)).toBe(true);
    expect(matchesFilter(task(feature, maya), f)).toBe(false);
    expect(matchesFilter(task(bug, leo), f)).toBe(false);
  });
});

describe("URL round trip", () => {
  it("parses, de-duplicates and drops junk", () => {
    expect(
      parseFilter({ type: "a,b,a,<script>", assignee: ["x", "y"] }),
    ).toEqual({ types: ["a", "b"], assignees: ["x", "y"] });
    expect(parseFilter({})).toEqual(EMPTY_FILTER);
  });

  it("writes only the groups in use", () => {
    const params = new URLSearchParams("view=board&type=old");
    writeFilter(params, { types: [], assignees: ["u1", "u2"] });
    expect(params.toString()).toBe("view=board&assignee=u1%2Cu2");
  });
});
