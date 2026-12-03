import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Mode, modeOf, parseBeatmap, serializeBeatmap, versionOf } from "../src/core/beatmap";
import { guessSource } from "../src/core/mapset";
import { sameBeatGrid, sampleContextAt, velocityAt } from "../src/core/timing";
import { sampleMap } from "./fixtures";

describe("beatmap", () => {
  it("round-trips byte for byte", () => {
    const text = sampleMap({ mode: Mode.Standard });
    expect(serializeBeatmap(parseBeatmap(text))).toBe(text);
  });

  it("keeps a BOM and LF endings", () => {
    const text = "﻿" + sampleMap({ mode: Mode.Mania }).replace(/\r\n/g, "\n");
    expect(serializeBeatmap(parseBeatmap(text))).toBe(text);
  });

  it("reads settings and entries", () => {
    const map = parseBeatmap(sampleMap({ mode: Mode.Mania, version: "hs" }));
    expect(modeOf(map)).toBe(Mode.Mania);
    expect(versionOf(map)).toBe("hs");
    expect(map.timingPoints).toHaveLength(3);
    expect(map.hitObjects).toHaveLength(2);
  });

  it("looks up hitsound timing with 5 ms leniency", () => {
    const map = parseBeatmap(sampleMap({ mode: Mode.Standard }));
    // The greenline at 1003 controls a note at 1000.
    expect(sampleContextAt(map, 1000).volume).toBe(40);
    expect(sampleContextAt(map, 990).volume).toBe(60);
    expect(velocityAt(map.timingPoints, 2000)).toBe(2);
  });
});

describe("copy eligibility", () => {
  it("compares red line offsets, BPM and meter independently of greenlines", () => {
    const map = (timing: string[]) => parseBeatmap(sampleMap({ mode: Mode.Mania, timing }));
    const source = map(["0,500,4,2,0,60,1,0", "500,-100,4,2,0,60,0,0"]);
    expect(sameBeatGrid(source, map(["0,500.0,4,3,1,30,1,1"]))).toBe(true);
    expect(sameBeatGrid(source, map(["1,500,4,2,0,60,1,0"]))).toBe(false);
    expect(sameBeatGrid(source, map(["0,400,4,2,0,60,1,0"]))).toBe(false);
    expect(sameBeatGrid(source, map(["0,500,3,2,0,60,1,0"]))).toBe(false);
  });

  it("recognizes spaced keywords and breaks named mania ties using the unique key count", () => {
    const map = (version: string, keys: number) => parseBeatmap(sampleMap({ mode: Mode.Mania, version, keys }));
    const hard = map("Hard", 4);
    const hitsounds = map("4K Hit Sound", 4);
    const keysounds = map("7K_key-sounding", 7);
    expect(guessSource([hard, hitsounds])).toBe(1);
    expect(guessSource([hard, hitsounds, keysounds])).toBe(2);
    expect(guessSource([hard, map("7K Expert", 7)])).toBeUndefined();
  });
});

// Real mapsets are not committed. Point HSTOOL_MAPS at a folder of mapset folders to
// check that every .osu in them survives a round trip unchanged.
const mapsDir = process.env.HSTOOL_MAPS;
describe.runIf(mapsDir)("real maps", () => {
  const files = mapsDir
    ? readdirSync(mapsDir)
        .map((d) => join(mapsDir, d))
        .filter((d) => statSync(d).isDirectory())
        .flatMap((d) =>
          readdirSync(d)
            .filter((f) => f.endsWith(".osu"))
            .map((f) => join(d, f)),
        )
    : [];
  it.each(files)("round-trips %s", (file) => {
    const text = readFileSync(file, "utf8");
    expect(serializeBeatmap(parseBeatmap(text))).toBe(text);
  });
});
