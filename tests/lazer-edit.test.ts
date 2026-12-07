import { describe, expect, it } from "vitest";
import { findLazerEdit, newLazerEditWatch, watchLazerEdits } from "../src/core/lazer-edit";
import { isLazerEditFolder } from "../src/core/mapset-selection";

const header = (fields: Record<string, string | number>) =>
  `osu file format v14\r\n\r\n[Metadata]\r\n${Object.entries(fields).map(([key, value]) => `${key}:${value}`).join("\r\n")}\r\n`;

const submitted = {
  path: "/tmp/" + "a".repeat(64),
  saved: 2,
  headers: [
    header({ Title: "Battle of Salvation", Artist: "Kagetora.", ArtistUnicode: "影虎。", Version: "Ultra", BeatmapID: 4809993, BeatmapSetID: 2260078 }),
    header({ Title: "Battle of Salvation", Artist: "Kagetora.", Version: "Another", BeatmapID: 4812092, BeatmapSetID: 2260078 }),
  ],
};
const local = {
  path: "/tmp/" + "b".repeat(64),
  saved: 3,
  headers: [header({ Title: "Draft", Artist: "Someone", Version: "Insane", BeatmapID: 0, BeatmapSetID: -1 })],
};
const leftover = { path: "/tmp/" + "c".repeat(64), saved: 1, headers: [header({ Title: "Old", Version: "Hard", BeatmapID: 99 })] };
const newestFirst = [local, submitted, leftover];

describe("lazer Edit externally folders", () => {
  it("follows the difficulty lazer reports by its submitted ID", () => {
    const report = { id: 4812092, setId: 2260078, name: "影虎。 - Battle of Salvation [Another]" };
    expect(findLazerEdit(newestFirst, report, new Set())).toBe(submitted);
  });

  it("falls back to the submitted set when the difficulty is new", () => {
    expect(findLazerEdit(newestFirst, { id: 5_000_000, setId: 2260078, name: "x" }, new Set())).toBe(submitted);
  });

  it("matches a local, unsubmitted difficulty by its artist, title and difficulty name", () => {
    expect(findLazerEdit(newestFirst, { id: -1, setId: null, name: "Someone - Draft [Insane]" }, new Set())).toBe(local);
  });

  it("without the feed, takes the newest folder that appeared while watching", () => {
    expect(findLazerEdit(newestFirst, null, new Set([submitted.path, leftover.path]))).toBe(submitted);
    expect(findLazerEdit(newestFirst, null, new Set())).toBeNull();
  });

  it("ignores folders without a match and nothing fresh", () => {
    expect(findLazerEdit(newestFirst, { id: 7, setId: 8, name: "Nobody - Nothing [None]" }, new Set())).toBeNull();
  });

  it("shows a folder once lazer has finished copying it, and keeps it while the app writes to it", () => {
    const watch = newLazerEditWatch();
    expect(watchLazerEdits(watch, [])).toEqual({ folders: [], fresh: new Set() });
    const copying = { path: local.path, saved: 3, bytes: 100 };
    expect(watchLazerEdits(watch, [copying]).folders).toEqual([]);
    const copied = { ...copying, bytes: 4_000_000 };
    expect(watchLazerEdits(watch, [copied]).folders).toEqual([]);
    expect(watchLazerEdits(watch, [copied])).toEqual({ folders: [copied], fresh: new Set([local.path]) });
    const written = { ...copied, saved: 9, bytes: 4_000_100 };
    expect(watchLazerEdits(watch, [written])).toEqual({ folders: [written], fresh: new Set([local.path]) });
    expect(watchLazerEdits(watch, []).folders).toEqual([]);
    expect(watchLazerEdits(watch, [copied]).folders).toEqual([]);
  });

  it("treats a startup folder as new once it was removed and mounted again", () => {
    const watch = newLazerEditWatch();
    const old = { path: leftover.path, saved: 1, bytes: 10 };
    const mounted = { path: submitted.path, saved: 2, bytes: 20 };
    watchLazerEdits(watch, [old, mounted]);
    expect(watchLazerEdits(watch, [old, mounted])).toEqual({ folders: [old, mounted], fresh: new Set() });
    watchLazerEdits(watch, [old]);
    const again = { ...mounted, saved: 5 };
    watchLazerEdits(watch, [old, again]);
    expect(watchLazerEdits(watch, [old, again]).fresh).toEqual(new Set([submitted.path]));
  });

  it("matches Windows and Flatpak paths the same way", () => {
    const hash = "d".repeat(64);
    const windows = { ...submitted, path: `C:\\Users\\Mapper\\AppData\\Local\\Temp\\${hash}` };
    const flatpak = { ...local, path: `/run/user/1000/.flatpak/sh.ppy.osu/tmp/${hash}` };
    expect(findLazerEdit([windows], { id: 4809993, setId: 2260078, name: "x" }, new Set())).toBe(windows);
    expect(findLazerEdit([flatpak], null, new Set([flatpak.path]))).toBe(flatpak);
    expect([windows.path, `${windows.path}\\`, flatpak.path].every(isLazerEditFolder)).toBe(true);
  });

  it("matches by name when the IDs are past the header lazer's reader keeps", () => {
    const longHeader = { path: "/tmp/" + "e".repeat(64), saved: 1, headers: [header({ Title: "Song", Artist: "A", Version: "Hard" })] };
    expect(findLazerEdit([longHeader], { id: 123, setId: 45, name: "A - Song [Hard]" }, new Set())).toBe(longHeader);
  });
});
