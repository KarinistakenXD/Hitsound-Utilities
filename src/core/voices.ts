import { type Beatmap, type HitObject, Mode, modeOf } from "./beatmap";
import {
  getEdgeSets,
  getEdgeSound,
  getHitSample,
  getHitSound,
  isSlider,
  isSpinner,
  maniaColumn,
  sliderEdgeTimes,
} from "./hitobjects";
import { storyboardSamples } from "./storyboard";
import { SampleSet, sampleContextAt } from "./timing";

export const WHISTLE = 2;
export const FINISH = 4;
export const CLAP = 8;
const ADDITIONS = WHISTLE | FINISH | CLAP;

// Everything one object edge plays, with inheritance already resolved.
export type Voice =
  | {
      kind: "sample";
      normalSet: SampleSet;
      additionSet: SampleSet;
      additions: number; // whistle/finish/clap bits; the hitnormal always plays
      index: number;
      volume: number;
    }
  | { kind: "file"; file: string; volume: number };

// A point where a player hit plays a sound: a circle, a slider head/repeat/tail, a
// spinner end, a mania note or hold head. Slider body sounds and ticks are not edges.
export interface Edge {
  object: HitObject;
  time: number;
  sliderEdge?: number;
  column: number; // mania column, or 0
}

export function edgesOf(map: Beatmap): Edge[] {
  const keys = Number(map.difficulty.get("CircleSize") ?? 4);
  const mania = modeOf(map) === Mode.Mania;
  const edges: Edge[] = [];
  for (const object of map.hitObjects) {
    const column = mania ? maniaColumn(object, keys) : 0;
    if (isSlider(object)) {
      sliderEdgeTimes(map, object).forEach((time, sliderEdge) => edges.push({ object, time, sliderEdge, column }));
    } else if (isSpinner(object)) {
      edges.push({ object, time: Number(object.fields[5]), column });
    } else {
      edges.push({ object, time: object.time, column });
    }
  }
  return edges.sort((a, b) => a.time - b.time || a.column - b.column);
}

export function voiceOf(map: Beatmap, edge: Edge, context = sampleContextAt(map, edge.time)): Voice {
  const o = edge.object;
  const [sampleNormal, sampleAddition, index, volume, file] = getHitSample(o);
  const finalVolume = volume || context.volume;
  // A filename replaces every other sound. On a slider it applies to all edges alike.
  if (file) return { kind: "file", file, volume: finalVolume };

  // An edge set of 0 falls back to the slider's own sets, then to the timing point.
  const [edgeNormal, edgeAddition] = edge.sliderEdge === undefined ? [0, 0] : getEdgeSets(o, edge.sliderEdge);
  const normalRaw = edgeNormal || sampleNormal;
  const additionRaw = edgeAddition || sampleAddition;
  const bits = edge.sliderEdge === undefined ? getHitSound(o) : getEdgeSound(o, edge.sliderEdge);
  const normalSet = normalRaw || context.sampleSet;
  return {
    kind: "sample",
    normalSet,
    additionSet: additionRaw || normalSet,
    additions: bits & ADDITIONS,
    index: index || context.index,
    volume: finalVolume,
  };
}

// A filename is per object, so a single slider edge can't be given its own file.
export const canPlayFile = (edge: Edge) => edge.sliderEdge === undefined;

export function sameVoice(a: Voice, b: Voice): boolean {
  if (a.kind === "file" || b.kind === "file") {
    return (
      a.kind === "file" && b.kind === "file" && a.file.toLowerCase() === b.file.toLowerCase() && a.volume === b.volume
    );
  }
  return (
    a.normalSet === b.normalSet &&
    a.additionSet === b.additionSet &&
    a.additions === b.additions &&
    a.index === b.index &&
    a.volume === b.volume
  );
}

const SET_NAMES = ["", "normal", "soft", "drum"];
const ADDITION_NAMES: [number, string][] = [
  [WHISTLE, "whistle"],
  [FINISH, "finish"],
  [CLAP, "clap"],
];

// The sample files a voice plays, without extension ("soft-hitnormal2"). Index 0 means
// osu!'s built-in skin samples, which have no file in the mapset.
export function sampleNames(voice: Voice): { name: string; volume: number }[] {
  if (voice.kind === "file") return [{ name: voice.file, volume: voice.volume }];
  const suffix = voice.index > 1 ? String(voice.index) : "";
  const names = [`${SET_NAMES[voice.normalSet]}-hitnormal${suffix}`];
  for (const [bit, name] of ADDITION_NAMES) {
    if (voice.additions & bit) names.push(`${SET_NAMES[voice.additionSet]}-hit${name}${suffix}`);
  }
  return names.map((name) => ({ name, volume: voice.volume }));
}

// Keep the origin so Detective can distinguish a match on a note from one in the storyboard.
export function soundOccurrences(map: Beatmap, { includeHitnormals = true } = {}) {
  const out: { time: number; name: string; volume: number; storyboard: boolean }[] = [];
  for (const edge of edgesOf(map)) {
    const voice = voiceOf(map, edge);
    const samples = sampleNames(voice);
    // For a generated sample voice, the first sample is the hitnormal.
    if (!includeHitnormals && voice.kind === "sample") samples.shift();
    for (const s of samples) out.push({ time: edge.time, ...s, storyboard: false });
  }
  for (const s of storyboardSamples(map)) {
    out.push({ time: s.time, name: s.file, volume: s.volume, storyboard: true });
  }
  return out
    .map((s) => ({ ...s, name: s.name.toLowerCase().replace(/\.(wav|ogg|mp3)$/, "") }))
    .sort((a, b) => a.time - b.time);
}

export function playedSounds(map: Beatmap) {
  return soundOccurrences(map).map(({ time, name, volume }) => ({ time, name, volume }));
}
