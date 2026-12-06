import { describe, expect, it } from "vitest";
import { findEditorMapset, isLazerEditFolder, isMapsetInSongs, selectRecentMapset } from "../src/core/mapset-selection";

describe("findEditorMapset", () => {
  const file = "Artist - Song (Mapper) [Piano].osu";
  const current = { path: "current", osuNames: [file.toUpperCase()] };
  const latest = { path: "latest", osuNames: ["Artist - Song (Mapper) [Hard].osu"] };

  it("finds the exact editor filename regardless of save order or Windows filename case", () => {
    expect(findEditorMapset([latest, current], file)).toBe(current);
  });

  it("returns no match for an absent, unknown or ambiguous filename", () => {
    expect(findEditorMapset([latest, current], null)).toBeNull();
    expect(findEditorMapset([latest], file)).toBeNull();
    expect(findEditorMapset([latest, current, { ...current, path: "copy" }], file)).toBeNull();
  });
});

const recent = [
  { path: "newest", saved: 9 },
  { path: "other", saved: 5 },
];

describe("selectRecentMapset", () => {
  it("uses the newest file only on initial load and keeps a selection during scans", () => {
    const selected = { path: "other", saved: 5, revision: 0 };
    expect(selectRecentMapset(selected, recent, "manual")).toEqual({ ...selected, revision: 1 });
    expect(selectRecentMapset(selected, recent, "scan")).toBe(selected);
    expect(selectRecentMapset(null, recent, "scan")).toEqual({ path: "newest", saved: 9, revision: 0 });
  });

  it("reloads an automatically selected set only if its save time changed", () => {
    const selected = { path: "newest", saved: 8, revision: 2 };
    const updated = selectRecentMapset(selected, recent, "scan");
    expect(updated).toEqual({ path: "newest", saved: 9, revision: 3 });
    expect(selectRecentMapset(updated, recent, "scan")).toBe(updated);
  });

  it("keeps a standalone selection and avoids a second reload after a write", () => {
    const selected = { path: "other", saved: 4, revision: 7 };
    expect(selectRecentMapset(selected, recent, "written")).toEqual({ ...selected, saved: 5 });
    expect(selectRecentMapset(selected, [], "scan")).toBe(selected);
  });
});

describe("isMapsetInSongs", () => {
  it("allows descendants and Windows path spelling differences", () => {
    expect(isMapsetInSongs("c:/Games/osu!/songs/Example/", "C:\\Games\\osu!\\Songs")).toBe(true);
    expect(isMapsetInSongs("/home/osu/Songs/Example", "/home/osu/Songs/")).toBe(true);
  });

  it("keeps siblings and standalone mapsets outside Songs", () => {
    expect(isMapsetInSongs("/home/osu/SongsBackup/Example", "/home/osu/Songs")).toBe(false);
    expect(isMapsetInSongs("/home/osu/songs/Example", "/home/osu/Songs")).toBe(false);
    expect(isMapsetInSongs("/home/Example", null)).toBe(false);
  });
});

describe("isLazerEditFolder", () => {
  it("recognises lazer's Edit externally copy by its hash folder name", () => {
    const hash = "0123456789abcdef".repeat(4);
    expect(isLazerEditFolder(["C:", "Users", "me", "AppData", "Local", "Temp", hash].join("\\"))).toBe(true);
    expect(isLazerEditFolder(`/tmp/${hash.toUpperCase()}/`)).toBe(true);
    expect(isLazerEditFolder(String.raw`C:\osu!\Songs\123 Artist - Song`)).toBe(false);
    expect(isLazerEditFolder(`/tmp/${hash.slice(1)}`)).toBe(false);
  });
});
