import { describe, expect, it } from "vitest";
import { Mode, parseBeatmap } from "../src/core/beatmap";
import { compareHitsounds, driftGroups, missingSampleFiles } from "../src/core/detective";
import { sampleMap } from "./fixtures";

function mania(objects: string[], events: string[] = []) {
  return parseBeatmap(
    sampleMap({ mode: Mode.Mania, objects }).replace("//Storyboard Sound Samples", events.join("\r\n")),
  );
}

describe("compareHitsounds", () => {
  it("separates a nearby misplaced note from a missing note and storyboard-only sound", () => {
    const reference = mania([
      "64,192,1000,1,0,0:0:0:40:Near.wav",
      "64,192,2000,1,0,0:0:0:40:Missing.wav",
      "64,192,3000,1,0,0:0:0:40:Background.wav",
    ]);
    const target = mania(["64,192,1050,1,0,0:0:0:0:"], ['Sample,3000,0,"Background.wav",40']);
    const groups = driftGroups(reference, target);
    expect(groups.find(({ kind }) => kind === "nearby")?.sounds).toMatchObject([
      { time: 1000, nearbyNoteTime: 1050, name: "near" },
    ]);
    expect(groups.find(({ kind }) => kind === "no-note")?.sounds).toMatchObject([{ time: 2000, name: "missing" }]);
    expect(groups.find(({ kind }) => kind === "background")?.sounds).toMatchObject([{ time: 3000, name: "background" }]);
  });

  it("matches a keysound moved to the storyboard within 2 ms and ignores implicit hitnormals", () => {
    const reference = mania(["64,192,1000,1,0,0:0:0:40:Keys\\Kick.WAV"]);
    const target = mania(
      ["64,192,1000,1,0,0:0:0:0:", "192,192,1000,1,0,0:0:0:0:"],
      ['Sample,1002,0,"keys/kick.wav",40'],
    );
    expect(compareHitsounds(reference, target)).toEqual({
      referenceOnly: [],
      targetOnly: [],
      storyboarded: [{ time: 1002, name: "keys/kick", volume: 40, targetNoteCount: 2 }],
    });
  });

  it("reports a storyboard match without any target note separately from absent sound", () => {
    const reference = mania(["64,192,1000,1,8,0:0:0:60:"]);
    const target = mania([], ['Sample,1000,0,"soft-hitclap.wav",60']);
    expect(compareHitsounds(reference, target)).toEqual({
      referenceOnly: [],
      targetOnly: [],
      storyboarded: [{ time: 1000, name: "soft-hitclap", volume: 60, targetNoteCount: 0 }],
    });
  });

  it("uses a matching target note before an identical storyboard sample at the same time", () => {
    const note = "64,192,1000,1,0,0:0:0:60:Kick.wav";
    const target = mania([note], ['Sample,1000,0,"Kick.wav",60']);
    expect(compareHitsounds(mania([note]), target)).toEqual({
      referenceOnly: [],
      targetOnly: [{ time: 1000, name: "kick", volume: 60 }],
      storyboarded: [],
    });
  });

  it("does not flag a storyboard placement when a matching note is also in the time window", () => {
    const reference = mania(["64,192,1000,1,0,0:0:0:60:Kick.wav"]);
    const target = mania(["64,192,1001,1,0,0:0:0:60:Kick.wav"], ['Sample,999,0,"Kick.wav",60']);
    expect(compareHitsounds(reference, target).storyboarded).toEqual([]);
  });

  it("matches each occurrence at most once, even when both reference sounds are in tolerance", () => {
    const reference = mania([
      "64,192,1000,1,0,0:0:0:40:Kick.wav",
      "192,192,1000,1,0,0:0:0:40:Kick.wav",
    ]);
    const target = mania(["64,192,1001,1,0,0:0:0:40:Kick.wav"]);
    expect(compareHitsounds(reference, target)).toEqual({
      referenceOnly: [{ time: 1000, name: "kick", volume: 40, hasTargetEdge: true }],
      targetOnly: [],
      storyboarded: [],
    });
  });

  it("separates sounds at times with no target edge from differences at an existing edge", () => {
    const reference = mania([
      "64,192,1000,1,2,0:0:0:40:",
      "64,192,1500,1,0,0:0:0:40:soft-hitnormal.wav",
    ]);
    const target = mania(["64,192,1000,1,2,0:0:0:60:", "64,192,1503,1,0,0:0:0:40:soft-hitnormal.wav"]);
    expect(compareHitsounds(reference, target)).toEqual({
      referenceOnly: [
        { time: 1000, name: "soft-hitwhistle", volume: 40, hasTargetEdge: true },
        { time: 1500, name: "soft-hitnormal", volume: 40, hasTargetEdge: false, nearbyNoteTime: 1503 },
      ],
      targetOnly: [
        { time: 1000, name: "soft-hitwhistle", volume: 60 },
        { time: 1503, name: "soft-hitnormal", volume: 40 },
      ],
      storyboarded: [],
    });
  });
});

describe("missingSampleFiles", () => {
  it("checks explicitly named files by relative path and extension and reports one earliest reference", () => {
    const map = mania(
      [
        "64,192,1000,1,2,0:0:0:0:FX\\Kick.WAV",
        "64,192,1500,1,2,0:0:0:0:Snare.wav",
        "192,192,1600,1,2,0:0:0:0:snare.WAV",
      ],
      ['Sample,1200,0,"fx/kick.wav",40', "Sample,1400,0,SNARE.wav,0"],
    );
    expect(missingSampleFiles(map, ["fx/kick.wav", "snare.ogg"])).toEqual([{ time: 1400, file: "SNARE.wav" }]);
  });
});
