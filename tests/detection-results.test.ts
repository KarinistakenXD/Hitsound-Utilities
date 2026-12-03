import { describe, expect, it } from "vitest";
import { detectionReference, detectionResults } from "../src/app/detection-results";
import { Mode, parseBeatmap } from "../src/core/beatmap";
import type { Difficulty } from "../src/core/mapset";
import { sampleMap } from "./fixtures";

function difficulty(version: string, objects: string[], events: string[] = [], stars?: number): Difficulty {
  const text = sampleMap({ mode: Mode.Mania, version, objects })
    .replace("//Storyboard Sound Samples", events.join("\r\n"));
  return { file: `${version}.osu`, text, map: parseBeatmap(text), stars };
}

describe("Detection results", () => {
  it("defaults to a comparable reference and still respects a named or selected reference", () => {
    const easy = difficulty("Easy", ["64,192,1000,1,0"]);
    const hard = difficulty("Hard", ["64,192,1000,1,0", "64,192,1500,1,0"]);
    const named = difficulty("HS", ["64,192,1000,1,0"]);
    expect(detectionReference([easy, hard])).toBe(hard);
    expect(detectionReference([easy, hard, named])).toBe(named);
    expect(detectionReference([easy, hard, named], easy.file)).toBe(easy);
  });

  it("keeps each changed sound in a shared-snap row and shows the actual samples per hitobject", () => {
    const reference = difficulty("HS", [
      "64,192,1000,1,0,0:0:0:40:Kick.wav",
      "192,192,1000,1,0,0:0:0:50:Hat.wav",
    ]);
    const target = difficulty("Hard", [
      "64,192,1001,1,0,0:0:0:50:Kick.wav",
      "192,192,1001,1,0,0:0:0:50:Hat.wav",
    ]);
    const [report] = detectionResults([reference, target], ["Kick.wav", "Hat.wav"], reference);
    expect(report?.issues).toHaveLength(1);
    expect(report?.issues[0]).toMatchObject({
      time: 1000,
      findings: [
        { kind: "reference-only", time: 1000, name: "kick", volume: 40 },
        { kind: "target-only", time: 1001, name: "kick", volume: 50 },
      ],
      reference: { hitobjects: [
        { time: 1000, column: 1, samples: [{ name: "Kick.wav", volume: 40 }] },
        { time: 1000, column: 2, samples: [{ name: "Hat.wav", volume: 50 }] },
      ] },
      target: { hitobjects: [
        { time: 1001, column: 1, samples: [{ name: "Kick.wav", volume: 50 }] },
        { time: 1001, column: 2, samples: [{ name: "Hat.wav", volume: 50 }] },
      ] },
    });
  });

  it("keeps nearby and sparse differences reviewable and preserves both storyboard placement cases", () => {
    const reference = difficulty("HS", [
      "64,192,1000,1,0,0:0:0:40:Near.wav",
      "64,192,2000,1,0,0:0:0:40:Cut.wav",
      "64,192,3000,1,0,0:0:0:40:WithObject.wav",
      "64,192,4000,1,0,0:0:0:40:WithoutObject.wav",
      "64,192,5000,1,0",
    ], [], 5);
    const target = difficulty("Easy", ["64,192,1070,1,0,0:0:0:40:Near.wav", "64,192,3000,1,0"], [
      'Sample,3000,0,"WithObject.wav",40',
      'Sample,4000,0,"WithoutObject.wav",40',
    ], 2);
    const [report] = detectionResults([reference, target], ["Near.wav", "Cut.wav", "WithObject.wav", "WithoutObject.wav"], reference);
    expect(report?.issues).toEqual([]);
    expect(report?.review).toMatchObject([
      { time: 1000, nearbyTime: 1070, findings: [{ kind: "nearby" }], target: { hitobjects: [{ time: 1070 }] } },
      { time: 1070, findings: [{ kind: "off-snap-target" }] },
      { time: 2000, findings: [{ kind: "sparse" }] },
      { time: 3000, findings: [{ kind: "storyboard-with-hitobject", name: "withobject" }], target: { hitobjects: [{ time: 3000 }] } },
    ]);
    expect(report?.expected).toMatchObject([
      { time: 4000, findings: [{ kind: "storyboard", name: "withoutobject" }], target: { hitobjects: [], storyboard: [{ name: "WithoutObject.wav" }] } },
    ]);
  });

  it("keeps missing files visible and does not treat a star gap alone as a sparse chart", () => {
    const reference = difficulty("HS", ["64,192,1000,1,0,0:0:0:40:Cut.wav", "64,192,2000,1,0"], [], 6);
    const target = difficulty("Easy", ["64,192,1400,1,0,0:0:0:40:Missing.wav", "64,192,2000,1,0"], [], 2);
    const [report] = detectionResults([reference, target], ["Cut.wav"], reference);
    expect(report?.issues).toMatchObject([
      { time: 1000, findings: [{ kind: "missing-sound" }] },
      { time: 1400, findings: [{ kind: "missing-file", name: "Missing.wav" }] },
    ]);
    expect(report?.review).toMatchObject([{ time: 1400, findings: [{ kind: "off-snap-target" }] }]);
  });

  it("keeps an absent snap visible when a sparse target has a higher star rating", () => {
    const reference = difficulty("HS", [
      "64,192,1000,1,0,0:0:0:40:Cut.wav", "64,192,1600,1,0", "64,192,1800,1,0", "64,192,2000,1,0",
    ], [], 2);
    const target = difficulty("Hard", ["64,192,2000,1,0"], [], 5);
    const [report] = detectionResults([reference, target], ["Cut.wav"], reference);
    expect(report?.issues).toMatchObject([{ time: 1000, findings: [{ kind: "missing-sound" }] }]);
  });
});
