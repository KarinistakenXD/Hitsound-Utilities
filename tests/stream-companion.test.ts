import { describe, expect, it } from "vitest";
import { streamCompanionMapset } from "../src/app/stream-companion";

const songs = "C:\\osu!\\Songs";
const path = "c:/osu!/songs/12 Artist - Song/Artist - Song [Piano].OSU";
const other = "C:\\osu!\\Songs\\34 Other Map\\Artist - Other [Normal].osu";
const frame = (tokens: object) => JSON.stringify(tokens);

describe("StreamCompanion mapset tokens", () => {
  it("follows changes sent as separate tokens while the client is running", () => {
    const parse = streamCompanionMapset(songs);
    expect(parse(frame({ osuFileLocation: path }))).toBeUndefined();
    expect(parse(frame({ osuIsRunning: 1 }))).toBe("12 Artist - Song");
    expect(parse(frame({ osuFileLocation: other }))).toBe("34 Other Map");
    expect(parse("invalid JSON")).toBeUndefined();
    expect(parse(frame({ unrelated: "ignored" }))).toBeUndefined();
  });

  it("clears the previous map when the client exits or the location is empty", () => {
    const parse = streamCompanionMapset(songs);
    expect(parse(frame({ osuIsRunning: 1, osuFileLocation: path }))).toBe("12 Artist - Song");
    expect(parse(frame({ osuFileLocation: null }))).toBeNull();
    expect(parse(frame({ osuFileLocation: path }))).toBe("12 Artist - Song");
    expect(parse(frame({ osuIsRunning: 0, osuFileLocation: path }))).toBeNull();
    expect(parse(frame({ osuIsRunning: 1 }))).toBeNull();
  });

  it.each([
    "C:/osu!/Songs backup/Map/Test.osu",
    "C:/osu!/Songs/../Test.osu",
    "C:/osu!/Songs/Map/nested/Test.osu",
    "C:/osu!/Songs/Map/Test.wav",
    "C:/osu!/Songs/Map/Test.wav:Test.osu",
    "Map/Test.osu",
  ])("ignores a location outside a direct .osu subfolder match (%s)", (osuFileLocation) => {
    expect(streamCompanionMapset(songs)(frame({ osuIsRunning: 1, osuFileLocation }))).toBeNull();
  });
});
