import { describe, expect, it } from "vitest";
import { Mode, parseBeatmap } from "../src/core/beatmap";
import { edgesOf, sampleNames, voiceOf } from "../src/core/voices";
import { sampleMap } from "./fixtures";

const timing = ["0,500,4,2,3,60,1,0"]; // soft, index 3, volume 60
const voicesOf = (objects: string[], mode = Mode.Standard) => {
  const map = parseBeatmap(sampleMap({ mode, timing, objects }));
  return edgesOf(map).map((e) => voiceOf(map, e));
};

describe("voiceOf", () => {
  it("inherits set, index and volume from the timing point", () => {
    expect(voicesOf(["0,0,1000,1,6,0:3:0:0:"])).toEqual([
      { kind: "sample", normalSet: 2, additionSet: 3, additions: 6, index: 3, volume: 60 },
    ]);
  });

  it("lets a filename replace every other sound", () => {
    expect(voicesOf(["0,0,1000,1,8,0:0:0:40:Kick.wav"])).toEqual([{ kind: "file", file: "Kick.wav", volume: 40 }]);
  });

  it("falls back from edge sets to the slider's own sets", () => {
    const [head, tail] = voicesOf(["0,0,1000,2,0,L|140:0,1,140,2|0,0:0|1:0,3:0:0:0:"]);
    expect(head).toMatchObject({ normalSet: 3, additionSet: 3, additions: 2 });
    expect(tail).toMatchObject({ normalSet: 1, additions: 0 });
  });
});

describe("sampleNames", () => {
  it("names files the way osu! looks them up", () => {
    const [voice] = voicesOf(["0,0,1000,1,10,0:3:0:0:"]);
    expect(sampleNames(voice!).map((s) => s.name)).toEqual(["soft-hitnormal3", "drum-hitwhistle3", "drum-hitclap3"]);
  });
});
