import type { Beatmap } from "./beatmap";

export interface StoryboardSample {
  time: number;
  layer: number;
  file: string;
  volume: number;
}

// Sample,time,layer,"file",volume
const SAMPLE_LINE = /^Sample,(-?[\d.]+),(\d+),(?:"([^"]*)"|([^",]*))(?:,(\d+))?\s*$/;

export function storyboardSamples(map: Beatmap): StoryboardSample[] {
  const samples: StoryboardSample[] = [];
  for (const line of [...map.head, ...map.middle]) {
    const m = SAMPLE_LINE.exec(line);
    if (m) {
      samples.push({
        time: Number(m[1]),
        layer: Number(m[2]),
        file: m[3] ?? m[4]!.trimEnd(),
        volume: Number(m[5] ?? 100),
      });
    }
  }
  return samples;
}

export function formatSample(s: StoryboardSample): string {
  return `Sample,${s.time},${s.layer},"${s.file}",${s.volume}`;
}

// Replaces every storyboard sample in [Events]. New lines go where osu! puts them: after
// the "//Storyboard Sound Samples" comment, or at the end of the section.
export function setStoryboardSamples(map: Beatmap, samples: StoryboardSample[]) {
  const lines = samples
    .slice()
    .sort((a, b) => a.time - b.time)
    .map(formatSample);
  for (const bucket of [map.head, map.middle]) {
    const start = bucket.indexOf("[Events]");
    if (start < 0) continue;

    let end = bucket.findIndex((line, i) => i > start && /^\[\w+\]/.test(line));
    if (end < 0) end = bucket.length;
    const section = bucket.slice(start + 1, end).filter((line) => !SAMPLE_LINE.test(line));

    const marker = section.indexOf("//Storyboard Sound Samples");
    if (marker >= 0) {
      section.splice(marker + 1, 0, ...lines);
    } else {
      let last = section.length;
      while (last > 0 && section[last - 1]!.trim() === "") last--;
      section.splice(last, 0, ...lines);
    }
    bucket.splice(start + 1, end - start - 1, ...section);
    return;
  }
}
