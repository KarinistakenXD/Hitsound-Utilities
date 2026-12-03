import { describe, expect, it } from "vitest";
import { tosuMapset } from "../src/app/tosu";

const songs = "C:\\osu!\\Songs";
const map = {
  client: "stable",
  state: { number: 5 },
  folders: { songs: "c:/osu!/Songs/", beatmap: "12 Artist - Song" },
};

describe("live mapset messages", () => {
  it.each([0, 1, 2, 4, 5])("accepts stable state %s from the configured Songs folder", (number) => {
    expect(tosuMapset(JSON.stringify({ ...map, state: { number } }), songs)).toBe("12 Artist - Song");
  });

  it("uses the direct folder from older feeds", () => {
    expect(tosuMapset(JSON.stringify({
      state: map.state,
      folders: { songs },
      directPath: { beatmapFolder: "Older output" },
    }), songs)).toBe("Older output");
  });

  it("clears the live source when the game exits or uses a different library", () => {
    expect(tosuMapset(JSON.stringify({ ...map, state: { number: 3 } }), songs)).toBeNull();
    expect(tosuMapset(JSON.stringify({ ...map, client: "lazer" }), songs)).toBeNull();
    expect(tosuMapset(JSON.stringify(map), "C:\\another osu!\\Songs")).toBeNull();
  });

  it("ignores malformed, transitional and non-local folder values", () => {
    expect(tosuMapset("broken frame", songs)).toBeUndefined();
    expect(tosuMapset(JSON.stringify({ ...map, state: { number: 9 } }), songs)).toBeUndefined();
    for (const beatmap of ["", ".", "..", "../Other Map", "C:\\Music"]) {
      expect(tosuMapset(JSON.stringify({ ...map, folders: { songs, beatmap } }), songs)).toBeUndefined();
    }
  });
});
