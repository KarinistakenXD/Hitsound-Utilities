import { describe, expect, it } from "vitest";
import { mapsetWebId } from "../src/core/mapset-web-id";

const metadata = (set: string, beatmap: string) => new Map([["BeatmapSetID", set], ["BeatmapID", beatmap]]);

describe("submitted map IDs", () => {
  it("uses the set ID shared by submitted and local difficulties", () => {
    expect(mapsetWebId([metadata("123", "456"), metadata("-1", "0")])).toEqual({ setId: 123 });
  });

  it("uses a submitted difficulty when the set ID is absent", () => {
    expect(mapsetWebId([metadata("-1", "0"), metadata("", "456")])).toEqual({ beatmapId: 456 });
  });

  it("distinguishes conflicting and local metadata", () => {
    expect(mapsetWebId([metadata("123", "45"), metadata("124", "46")])).toEqual({ conflicting: true });
    expect(mapsetWebId([metadata("0", "-1"), metadata("1e2", "4294967296")])).toEqual({});
  });
});
