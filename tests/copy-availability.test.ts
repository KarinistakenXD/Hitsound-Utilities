import { describe, expect, it } from "vitest";
import { Mode, parseBeatmap } from "../src/core/beatmap";
import { copyBlocker } from "../src/core/mapset";
import { sampleMap } from "./fixtures";

// One sample set throughout and nothing but plain hitnormals.
const plainTiming = ["0,500,4,2,0,60,1,0", "1000,-100,4,2,0,40,0,0"];
const PLAIN_OBJECTS = ["256,192,1000,1,0,0:0:0:0:", "64,192,1500,2,0,L|128:192,1,70"];
const plain = (objects = PLAIN_OBJECTS) =>
  parseBeatmap(sampleMap({ mode: Mode.Standard, timing: plainTiming, objects }));

describe("copyBlocker", () => {
  it("blocks a single difficulty, which has nothing to copy to", () => {
    expect(copyBlocker([plain()])).toBe("single");
    expect(copyBlocker([])).toBe("single");
  });

  it("blocks a mapset whose difficulties are only plain hitnormals", () => {
    expect(copyBlocker([plain(), plain()])).toBe("silent");
  });

  it("allows copying once any difficulty has something to copy", () => {
    const has = (map: ReturnType<typeof plain>) => copyBlocker([plain(), map]);
    // A whistle, finish or clap.
    expect(has(plain(["256,192,1000,1,2,0:0:0:0:"]))).toBeNull();
    // A slider end with an addition.
    expect(has(plain(["64,192,1500,2,0,L|128:192,1,70,0|8,0:0|0:0,0:0:0:0:"]))).toBeNull();
    // A per-note sample set, custom index or custom file.
    expect(has(plain(["256,192,1000,1,0,3:0:0:0:"]))).toBeNull();
    expect(has(plain(["256,192,1000,1,0,0:0:2:0:"]))).toBeNull();
    expect(has(plain(["256,192,1000,1,0,0:0:0:0:kick.wav"]))).toBeNull();
    // Timing points that switch sample set or use a custom index.
    expect(copyBlocker([plain(), parseBeatmap(sampleMap({ mode: Mode.Standard, timing: [...plainTiming, "1500,-100,4,3,0,40,0,0"], objects: PLAIN_OBJECTS }))])).toBeNull();
    expect(copyBlocker([plain(), parseBeatmap(sampleMap({ mode: Mode.Standard, timing: [...plainTiming, "1500,-100,4,2,2,40,0,0"], objects: PLAIN_OBJECTS }))])).toBeNull();
    // A storyboard sound in the difficulty.
    const withSound = parseBeatmap(sampleMap({ mode: Mode.Standard, timing: plainTiming, objects: PLAIN_OBJECTS }).replace(
      "//Storyboard Sound Samples", "//Storyboard Sound Samples\r\nSample,500,0,\"kick.wav\",100"));
    expect(copyBlocker([plain(), withSound])).toBeNull();
  });

  it("ignores volume changes, which unhitsounded maps often have", () => {
    const louder = parseBeatmap(sampleMap({ mode: Mode.Standard, timing: [...plainTiming, "1500,-100,4,2,0,90,0,0"], objects: PLAIN_OBJECTS }));
    expect(copyBlocker([plain(), louder])).toBe("silent");
  });
});
