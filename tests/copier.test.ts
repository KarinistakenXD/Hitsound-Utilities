import { describe, expect, it } from "vitest";
import { Mode, parseBeatmap, serializeBeatmap } from "../src/core/beatmap";
import { copyHitsounds, mergeSampleTiming } from "../src/core/copier";
import { setStoryboardSamples, storyboardSamples } from "../src/core/storyboard";
import { playedSounds } from "../src/core/voices";
import { sampleMap } from "./fixtures";

const timing = ["0,500,4,2,1,50,1,0"];
const files = ["soft-hitnormal.wav", "soft-hitwhistle.wav", "Kick.wav", "Snare.wav"];
const opts = { tolerance: 2, storyboardLeftovers: true };

const lines = (text: string) => serializeBeatmap(parseBeatmap(text)).split("\r\n");
const objectsOf = (map: ReturnType<typeof parseBeatmap>) => map.hitObjects.map((o) => o.fields.join(","));

function mania(objects: string[], keys = 4, t = timing) {
  return parseBeatmap(sampleMap({ mode: Mode.Mania, keys, timing: t, objects }));
}

describe("copyHitsounds", () => {
  it("puts sample voices on notes and keysounds that don't fit in the storyboard", () => {
    const source = mania(
      [
        "64,192,1000,1,2,0:0:0:0:", // hitnormal + whistle
        "192,192,1000,1,8,0:0:0:0:", // hitnormal + clap, same set: merges with the whistle
        "320,192,1000,1,0,0:0:0:75:Kick.wav",
      ],
      4,
    );
    const target = mania(["64,192,1000,1,0,0:0:0:0:"]);
    const report = copyHitsounds(source, target, files, opts);

    expect(objectsOf(target)).toEqual(["64,192,1000,1,10,0:0:0:0:"]);
    expect(storyboardSamples(target)).toEqual([{ time: 1000, layer: 0, file: "Kick.wav", volume: 75 }]);
    expect(report).toMatchObject({ placed: 1, storyboarded: 1, dropped: [] });
  });

  it("leaves extra target notes plain and assigns voices left to right", () => {
    const source = mania(["448,192,1000,1,0,0:0:0:75:Kick.wav"]);
    const target = mania(["64,192,1000,1,2,0:0:0:0:", "320,192,1000,1,0,0:0:0:0:Snare.wav"]);
    copyHitsounds(source, target, files, opts);
    expect(objectsOf(target)).toEqual(["64,192,1000,1,0,0:0:0:75:Kick.wav", "320,192,1000,1,0,0:0:0:0:"]);
  });

  it("still storyboards sounds from a full chord when the storyboard is off", () => {
    const source = mania(["64,192,1000,1,0,0:0:0:0:Kick.wav", "192,192,1000,1,0,0:0:0:0:Snare.wav"]);
    const target = mania(["64,192,1000,1,0,0:0:0:0:"]);
    const report = copyHitsounds(source, target, files, { ...opts, storyboardLeftovers: false });
    expect(objectsOf(target)).toEqual(["64,192,1000,1,0,0:0:0:0:Kick.wav"]);
    expect(storyboardSamples(target)).toEqual([{ time: 1000, layer: 0, file: "Snare.wav", volume: 50 }]);
    expect(report).toMatchObject({ placed: 1, storyboarded: 1, dropped: [] });
  });

  it("drops sounds with no note on their snap when the storyboard is off", () => {
    const source = mania(["64,192,1000,1,0,0:0:0:0:Kick.wav", "64,192,1500,1,0,0:0:0:0:Snare.wav"]);
    const target = mania(["64,192,1000,1,0,0:0:0:0:"]);
    const report = copyHitsounds(source, target, files, { ...opts, storyboardLeftovers: false });
    expect(report.dropped).toEqual([{ time: 1500, sound: "Snare.wav", reason: "no-note" }]);
    expect(storyboardSamples(target)).toEqual([]);
  });

  it("still copies the reference's own storyboard sounds when the storyboard is off", () => {
    const source = mania(["64,192,1000,1,0,0:0:0:0:Kick.wav"]);
    setStoryboardSamples(source, [{ time: 2000, layer: 0, file: "Snare.wav", volume: 60 }]);
    const target = mania(["64,192,1000,1,0,0:0:0:0:"]);
    copyHitsounds(source, target, files, { ...opts, storyboardLeftovers: false });
    expect(storyboardSamples(target)).toEqual([{ time: 2000, layer: 0, file: "Snare.wav", volume: 60 }]);
  });

  it("keeps a hold note's end time", () => {
    const source = mania(["64,192,1000,1,0,0:0:0:0:Kick.wav"]);
    const target = mania(["64,192,1000,128,0,1500:0:0:0:0:"]);
    copyHitsounds(source, target, files, opts);
    expect(objectsOf(target)).toEqual(["64,192,1000,128,0,1500:0:0:0:0:Kick.wav"]);
  });

  it("writes slider edges individually in standard", () => {
    // SliderMultiplier 1.4 at SV 1 and 500 ms/beat: 140 px takes one beat.
    const source = parseBeatmap(
      sampleMap({
        mode: Mode.Standard,
        timing,
        objects: ["0,0,1000,1,2,0:0:0:0:", "0,0,1500,1,8,3:0:0:0:"],
      }),
    );
    const target = parseBeatmap(sampleMap({ mode: Mode.Standard, timing, objects: ["0,0,1000,2,0,L|140:0,1,140"] }));
    copyHitsounds(source, target, files, opts);
    expect(objectsOf(target)).toEqual(["0,0,1000,2,0,L|140:0,1,140,2|8,0:0|3:0,0:0:0:0:"]);
    expect(playedSounds(target).map((s) => s.name)).toEqual([
      "soft-hitnormal",
      "soft-hitwhistle",
      "drum-hitnormal",
      "drum-hitclap",
    ]);
  });

  it("refuses taiko targets", () => {
    const source = mania(["64,192,1000,1,2,0:0:0:0:"]);
    const target = parseBeatmap(sampleMap({ mode: Mode.Taiko, timing, objects: ["0,0,1000,1,0,0:0:0:0:"] }));
    expect(() => copyHitsounds(source, target, files, opts)).toThrow(/Taiko/);
  });

  it("copies into a real-looking map and plays the same sounds", () => {
    const source = mania(
      ["64,192,1000,1,2,0:0:0:0:", "64,192,1250,1,0,0:0:0:0:Snare.wav", "192,192,1500,1,4,0:0:2:0:"],
      4,
      ["0,500,4,2,1,50,1,0", "1240,-100,4,2,1,80,0,0"],
    );
    const target = mania(["64,192,1000,1,0,0:0:0:0:", "64,192,1250,1,0,0:0:0:0:", "64,192,1500,1,0,0:0:0:0:"]);
    copyHitsounds(source, target, files, opts);
    const strip = (s: { time: number; name: string; volume: number }) => `${s.time} ${s.name} ${s.volume}`;
    expect(playedSounds(target).map(strip)).toEqual(playedSounds(source).map(strip));
  });
});

describe("mergeSampleTiming", () => {
  it("keeps target SV and kiai, takes volume, skips no-op greenlines", () => {
    const source = parseBeatmap(
      sampleMap({
        mode: Mode.Mania,
        timing: ["0,500,4,2,1,50,1,0", "1000,-100,4,2,1,80,0,0", "2000,-50,4,2,1,80,0,0"],
      }),
    );
    const target = parseBeatmap(
      sampleMap({ mode: Mode.Mania, timing: ["0,500,4,1,0,100,1,0", "500,-200,4,1,0,100,0,1"] }),
    );
    const added = mergeSampleTiming(source, target);
    // 2000 only changes SV in the source, so nothing is added there.
    expect(added).toBe(1);
    expect(target.timingPoints.map((p) => p.fields.join(","))).toEqual([
      "0,500,4,2,1,50,1,0",
      "500,-200,4,2,1,50,0,1",
      "1000,-200,4,2,1,80,0,1",
    ]);
  });

  it("leaves lines byte-identical when nothing changes", () => {
    const text = sampleMap({ mode: Mode.Mania });
    const map = parseBeatmap(text);
    mergeSampleTiming(parseBeatmap(text), map);
    expect(lines(serializeBeatmap(map))).toEqual(lines(text));
  });
});

describe("storyboard leftovers", () => {
  it("never storyboards a hitnormal on its own", () => {
    const source = mania(["64,192,1000,1,2,0:0:1:0:", "64,192,1250,1,0,0:0:1:0:"]);
    const target = mania([]);
    const report = copyHitsounds(source, target, files, opts);
    expect(storyboardSamples(target)).toEqual([{ time: 1000, layer: 0, file: "soft-hitwhistle.wav", volume: 50 }]);
    expect(report.dropped).toEqual([]);
  });
});
