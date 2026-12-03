import type { Beatmap, TimingPoint } from "./beatmap";

// osu! picks the timing point for a hitsound as if the object were 5 ms later, so a
// greenline placed slightly after a note still controls its sound.
export const HITSOUND_LENIENCY = 5;

export enum SampleSet {
  Inherit = 0,
  Normal = 1,
  Soft = 2,
  Drum = 3,
}

export interface SampleContext {
  sampleSet: SampleSet; // never Inherit
  index: number;
  volume: number;
}

// Last point at or before `time`, or the first point when `time` is before all of them.
// osu! applies the first timing point backwards in the same way.
export function pointAt(points: TimingPoint[], time: number): TimingPoint | undefined {
  let found = points[0];
  for (const p of points) {
    if (p.time > time) break;
    found = p;
  }
  return found;
}

export function defaultSampleSet(map: Beatmap): SampleSet {
  switch (map.general.get("SampleSet")) {
    case "Soft":
      return SampleSet.Soft;
    case "Drum":
      return SampleSet.Drum;
    default:
      return SampleSet.Normal; // "Normal" and "None"
  }
}

export function sampleContextAt(map: Beatmap, time: number): SampleContext {
  const p = pointAt(map.timingPoints, time + HITSOUND_LENIENCY);
  return {
    sampleSet: p && p.sampleSet !== 0 ? p.sampleSet : defaultSampleSet(map),
    index: p?.sampleIndex ?? 0,
    volume: p?.volume ?? 100,
  };
}

// Slider velocity multiplier at `time`. A red line resets it to 1; a greenline at the
// same time as the red line still applies.
export function velocityAt(points: TimingPoint[], time: number): number {
  let sv = 1;
  for (const p of points) {
    if (p.time > time) break;
    if (p.uninherited) sv = 1;
    else if (p.beatLength < 0) sv = Math.min(10, Math.max(0.1, -100 / p.beatLength));
  }
  return sv;
}

export function beatLengthAt(points: TimingPoint[], time: number): number {
  const reds = points.filter((p) => p.uninherited);
  return pointAt(reds, time)?.beatLength ?? 500;
}

export function sameBeatGrid(source: Beatmap, target: Beatmap): boolean {
  const sourcePoints = source.timingPoints.filter((point) => point.uninherited);
  const targetPoints = target.timingPoints.filter((point) => point.uninherited);
  return sourcePoints.length === targetPoints.length && sourcePoints.every((point, i) => {
    const other = targetPoints[i]!;
    return point.time === other.time && point.beatLength === other.beatLength && point.meter === other.meter;
  });
}
