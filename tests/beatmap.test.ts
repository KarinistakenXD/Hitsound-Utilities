import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Mode, modeOf, parseBeatmap, serializeBeatmap, versionOf } from "../src/core/beatmap";
import { sampleContextAt, velocityAt } from "../src/core/timing";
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
