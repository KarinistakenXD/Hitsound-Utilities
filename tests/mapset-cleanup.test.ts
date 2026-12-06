import { describe, expect, it } from "vitest";
import { Mode, parseBeatmap } from "../src/core/beatmap";
import { mappedLength, unusedDeletions, uploadLimit } from "../src/core/mapset-cleanup";
import { sampleMap } from "./fixtures";

const MB = 1_000_000;
const map = (objects: string[], mode = Mode.Standard) => parseBeatmap(sampleMap({ mode, objects }));

describe("mappedLength", () => {
  it("runs from the first object to the latest end among the difficulties", () => {
    const short = map(["256,192,1000,1,0,0:0:0:0:", "256,192,31000,1,0,0:0:0:0:"]);
    // A spinner and a hold note end later than they start.
    const spinner = map(["256,192,2000,12,0,95000,0:0:0:0:"]);
    const hold = map(["64,192,500,128,0,61000:0:0:0:0:"], Mode.Mania);
    expect(mappedLength([short])).toBe(30_000);
    expect(mappedLength([short, spinner, hold])).toBe(93_000);
    expect(mappedLength([])).toBe(0);
  });
});

describe("uploadLimit", () => {
  it("allows 5 MB plus 10 MB per minute, capped per client", () => {
    expect(uploadLimit(0)).toEqual({ stable: 5 * MB, lazer: 5 * MB });
    expect(uploadLimit(90_000)).toEqual({ stable: 20 * MB, lazer: 20 * MB });
    expect(uploadLimit(12 * 60_000)).toEqual({ stable: 100 * MB, lazer: 125 * MB });
    expect(uploadLimit(30 * 60_000)).toEqual({ stable: 100 * MB, lazer: 200 * MB });
  });
});

describe("unusedDeletions", () => {
  const rows = ["Kick.wav", "spare.wav", "soft-hitclap.wav", "sb-whoosh.ogg", "hit.wav"].map((file) => ({ file, size: 10 }));
  const used = new Set(["kick"]);

  it("offers only unused samples that no difficulty or storyboard text names", () => {
    const texts = [
      { name: "a.osu", text: "[Events]\nSample,0,0,\"SB-Whoosh.ogg\",100" },
      { name: "story.osb", text: "Sample,10,0,\"hit.ogg\",80" },
    ];
    const result = unusedDeletions(rows, used, texts);
    expect(result.deletable.map(({ file }) => file)).toEqual(["spare.wav"]);
    // Skin-named samples count as used; a storyboard that names the same stem keeps the file.
    expect(result.kept).toEqual([
      { file: "sb-whoosh.ogg", in: "a.osu" },
      { file: "hit.wav", in: "story.osb" },
    ]);
  });

  it("doesn't mistake a longer name for the sample", () => {
    const result = unusedDeletions([{ file: "1.wav", size: 1 }], new Set(), [{ name: "x.osb", text: "Sample,0,0,\"11.wav\",100" }]);
    expect(result.deletable.map(({ file }) => file)).toEqual(["1.wav"]);
  });
});
