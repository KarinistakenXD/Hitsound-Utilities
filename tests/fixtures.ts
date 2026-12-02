import { Mode } from "../src/core/beatmap";

// Minimal map text in the layout osu! stable writes (CRLF, blank line after sections).
export function sampleMap(opts: {
  mode: Mode;
  version?: string;
  keys?: number;
  sampleSet?: string;
  timing?: string[];
  objects?: string[];
}): string {
  const timing = opts.timing ?? [
    "0,500,4,2,0,60,1,0",
    "1003,-100,4,2,0,40,0,0",
    "2000,-50,4,2,1,50,0,1",
  ];
  const objects = opts.objects ?? ["256,192,1000,1,2,0:0:0:0:", "256,192,1500,1,0,0:0:0:0:"];
  return [
    "osu file format v14",
    "",
    "[General]",
    "AudioFilename: audio.mp3",
    `SampleSet: ${opts.sampleSet ?? "Soft"}`,
    `Mode: ${opts.mode}`,
    "",
    "[Metadata]",
    `Version:${opts.version ?? "Test"}`,
    "",
    "[Difficulty]",
    `CircleSize:${opts.keys ?? 4}`,
    "SliderMultiplier:1.4",
    "",
    "[Events]",
    "//Storyboard Sound Samples",
    "",
    "[TimingPoints]",
    ...timing,
    "",
    "",
    "[HitObjects]",
    ...objects,
    "",
  ].join("\r\n");
}
