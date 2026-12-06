import { describe, expect, it } from "vitest";
import { Mode, parseBeatmap } from "../src/core/beatmap";
import { formatCounts, formatIssues, noteSampleStems, unifyTargets } from "../src/core/sample-formats";
import type { SampleInfo } from "../src/core/sample-size";
import { sampleMap } from "./fixtures";

const info = (file: string, extra: Partial<SampleInfo> = {}): SampleInfo => ({
  file, size: 20_000, format: /\.mp3$/i.test(file) ? "mp3" : /\.ogg$/i.test(file) ? "ogg" : "wav", durationMs: 200, ...extra,
});

describe("noteSampleStems", () => {
  it("lists samples played by notes but not storyboard-only ones", () => {
    const map = parseBeatmap(sampleMap({ mode: Mode.Mania, objects: ["64,192,1000,1,0,0:0:0:0:Kick.mp3"] })
      .replace("[Events]", "[Events]\nSample,2000,0,\"Ambience.mp3\",60"));
    const stems = noteSampleStems([map]);
    expect(stems.has("kick")).toBe(true);
    expect(stems.has("ambience")).toBe(false);
  });
});

describe("formatCounts", () => {
  it("counts readable samples per format", () => {
    expect(formatCounts([info("a.wav"), info("b.wav"), info("c.ogg"), info("d.mp3"), info("e.wav", { format: "unknown" })]))
      .toEqual({ wav: 2, ogg: 1, mp3: 1 });
  });
});

describe("unifyTargets", () => {
  it("offers nothing when every sample already shares a rankable format", () => {
    expect(unifyTargets({ wav: 0, ogg: 5, mp3: 0 })).toEqual([]);
  });

  it("offers OGG for a WAV-only mapset, as the old switch did", () => {
    expect(unifyTargets({ wav: 4, ogg: 0, mp3: 0 })).toEqual(["ogg"]);
  });

  it("offers either rankable format when two or three formats are mixed, never MP3", () => {
    expect(unifyTargets({ wav: 3, ogg: 2, mp3: 0 })).toEqual(["ogg", "wav"]);
    expect(unifyTargets({ wav: 3, ogg: 2, mp3: 1 })).toEqual(["ogg", "wav"]);
    expect(unifyTargets({ wav: 0, ogg: 0, mp3: 2 })).toEqual(["ogg", "wav"]);
  });
});

describe("formatIssues", () => {
  const notes = new Set(["kick", "snare", "tick", "quiet", "soft-hitnormal"]);

  it("flags MP3 hitsounds on notes but allows storyboard MP3", () => {
    expect(formatIssues([info("Kick.mp3"), info("Ambience.mp3")], notes)).toEqual([{ kind: "mp3-hitsound", files: ["Kick.mp3"] }]);
  });

  it("flags note hitsounds shorter than 25 ms, except the blank file", () => {
    expect(formatIssues([info("tick.wav", { durationMs: 12 }), info("soft-hitnormal.wav", { size: 44, blank: true, durationMs: 0 })], notes))
      .toEqual([{ kind: "too-short", files: ["tick.wav"] }]);
  });

  it("flags silence that isn't the 44-byte blank file, and empty files", () => {
    expect(formatIssues([info("quiet.wav", { silent: true }), info("Snare.wav", { size: 0, format: "unknown" })], notes)).toEqual([
      { kind: "not-blank-silence", files: ["quiet.wav"] },
      { kind: "empty", files: ["Snare.wav"] },
    ]);
  });

  it("flags one name in two formats, since osu! plays only one", () => {
    expect(formatIssues([info("Kick.wav"), info("kick.ogg"), info("Snare.wav")], notes))
      .toEqual([{ kind: "same-name", files: ["Kick.wav", "kick.ogg"] }]);
  });
});
