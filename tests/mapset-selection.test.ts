import { describe, expect, it } from "vitest";
import { selectRecentMapset } from "../src/core/mapset-selection";

const recent = [
  { path: "newest", saved: 9 },
  { path: "other", saved: 5 },
];

describe("selectRecentMapset", () => {
  it("follows the newest mapset only on an automatic scan", () => {
    const selected = { path: "other", saved: 5, revision: 0 };
    expect(selectRecentMapset(selected, recent, "manual")).toEqual({ ...selected, revision: 1 });
    expect(selectRecentMapset(selected, recent, "auto")).toEqual({ path: "newest", saved: 9, revision: 0 });
  });

  it("reloads an automatically selected set only if its save time changed", () => {
    const selected = { path: "newest", saved: 8, revision: 2 };
    const updated = selectRecentMapset(selected, recent, "auto");
    expect(updated).toEqual({ path: "newest", saved: 9, revision: 3 });
    expect(selectRecentMapset(updated, recent, "auto")).toEqual(updated);
  });

  it("keeps a standalone selection and avoids a second reload after a write", () => {
    const selected = { path: "other", saved: 4, revision: 7 };
    expect(selectRecentMapset(selected, recent, "written")).toEqual({ ...selected, saved: 5 });
    expect(selectRecentMapset(selected, [], "auto")).toEqual(selected);
  });
});
