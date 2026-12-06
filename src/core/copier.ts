import { type Beatmap, Mode, modeOf, type TimingPoint } from "./beatmap";
import { isSlider, setEdge, setHitSample, setHitSound, sliderSlides } from "./hitobjects";
import { type StoryboardSample, setStoryboardSamples, storyboardSamples } from "./storyboard";
import { defaultSampleSet, pointAt, sampleContextAt } from "./timing";
import { canPlayFile, type Edge, edgesOf, sampleNames, type Voice, voiceOf } from "./voices";

export interface CopyOptions {
  // How far apart (ms) a source sound and a target note may be and still match.
  tolerance: number;
  // Put sounds with no target note on their snap into the storyboard, the usual keysound
  // workflow for mania. Otherwise they are reported as dropped. Extra sounds on a full
  // chord always go into the storyboard.
  storyboardLeftovers: boolean;
}

export const defaultOptions = (target: Beatmap): CopyOptions => ({
  tolerance: 2,
  storyboardLeftovers: modeOf(target) === Mode.Mania,
});

export type DropReason =
  | "no-note" // the target has no note near this time: normal for easier difficulties
  | "skin-sample" // index 0 sounds come from the skin and have no file to storyboard
  | "missing-file"
  | "slider-edge-volume"; // edge placed, but its own index/volume couldn't be kept

export interface DroppedSound {
  time: number;
  sound: string;
  reason: DropReason;
}

export interface CopyReport {
  placed: number; // voices written onto target notes
  storyboarded: number; // sample lines written to the storyboard
  dropped: DroppedSound[];
  timingPointsAdded: number;
}

// Copies every hitsound of `source` into `target`, replacing the target's own. The target
// is modified in place; `files` lists the mapset folder so leftovers can be matched to
// real sample files.
export function copyHitsounds(source: Beatmap, target: Beatmap, files: string[], options: CopyOptions): CopyReport {
  if (modeOf(target) === Mode.Taiko) throw new Error("Taiko hitsounds decide note colour, so they are never copied.");

  const report: CopyReport = { placed: 0, storyboarded: 0, dropped: [], timingPointsAdded: 0 };
  report.timingPointsAdded = mergeSampleTiming(source, target);

  const targetEdges = edgesOf(target);
  resetHitsounds(target);

  const storyboard: StoryboardSample[] = storyboardSamples(source);
  const fileIndex = new Map(files.map((f) => [f.toLowerCase(), f]));
  const claimed = new Set<Edge>();
  let cursor = 0;

  for (const group of groupByTime(edgesOf(source))) {
    const time = group[0]!.time;
    const voices = group.map((edge) => voiceOf(source, edge));

    while (cursor < targetEdges.length && targetEdges[cursor]!.time < time - options.tolerance) cursor++;
    const slots: Edge[] = [];
    for (let i = cursor; i < targetEdges.length && targetEdges[i]!.time <= time + options.tolerance; i++) {
      if (!claimed.has(targetEdges[i]!)) slots.push(targetEdges[i]!);
    }

    const { placed, leftover } = fitVoices(voices, slots);
    for (const [edge, voice] of placed) {
      claimed.add(edge);
      writeVoice(target, edge, voice, report);
    }
    report.placed += placed.length;

    for (const voice of leftover) {
      for (const { name, volume } of sampleNames(voice)) {
        // A hitnormal is note feedback; on its own in the storyboard it's a phantom tap.
        if (voice.kind === "sample" && name.includes("-hitnormal")) continue;
        // A full chord still keeps its extra sounds; the option only decides sounds with no note at all.
        if (!options.storyboardLeftovers && !slots.length) {
          report.dropped.push({ time, sound: name, reason: "no-note" });
          continue;
        }
        if (voice.kind === "sample" && voice.index === 0) {
          report.dropped.push({ time, sound: name, reason: "skin-sample" });
          continue;
        }
        const file = voice.kind === "file" ? fileIndex.get(name.toLowerCase()) : findSampleFile(fileIndex, name);
        if (!file) {
          report.dropped.push({ time, sound: name, reason: "missing-file" });
          continue;
        }
        storyboard.push({ time: Math.round(time), layer: 0, file, volume });
        report.storyboarded++;
      }
    }
  }

  setStoryboardSamples(target, storyboard);
  return report;
}

function groupByTime(edges: Edge[]): Edge[][] {
  const groups: Edge[][] = [];
  for (const edge of edges) {
    const last = groups.at(-1);
    if (last && Math.abs(last[0]!.time - edge.time) < 1) last.push(edge);
    else groups.push([edge]);
  }
  return groups;
}

// Decides which voice goes on which note. Sample voices are placed first (they need a
// note to sound right); files can always fall back to the storyboard.
function fitVoices(voices: Voice[], slots: Edge[]): { placed: [Edge, Voice][]; leftover: Voice[] } {
  const files = voices.filter((v) => v.kind === "file");
  const samples = mergeUntil(
    voices.filter((v) => v.kind === "sample"),
    slots.length,
  );
  const free = [...slots].sort((a, b) => a.column - b.column);
  const placed: [Edge, Voice][] = [];
  const leftover: Voice[] = [];
  for (const voice of samples) {
    const edge = free.shift();
    if (edge) placed.push([edge, voice]);
    else leftover.push(voice);
  }
  for (const voice of files) {
    const i = free.findIndex(canPlayFile);
    if (i >= 0) placed.push([free.splice(i, 1)[0]!, voice]);
    else leftover.push(voice);
  }
  return { placed, leftover };
}

// One object plays a hitnormal plus additions from a single set, so two voices can share
// a note when their hitnormal, index and volume agree and their additions fit one set.
function mergeUntil(voices: Voice[], slots: number): Voice[] {
  const list = [...voices];
  while (list.length > Math.max(slots, 1)) {
    let merged = false;
    for (let i = 0; i < list.length && !merged; i++) {
      for (let j = i + 1; j < list.length && !merged; j++) {
        const m = mergeVoices(list[i]!, list[j]!);
        if (m) {
          list.splice(j, 1);
          list[i] = m;
          merged = true;
        }
      }
    }
    if (!merged) break;
  }
  return list;
}

function mergeVoices(a: Voice, b: Voice): Voice | undefined {
  if (a.kind !== "sample" || b.kind !== "sample") return;
  if (a.normalSet !== b.normalSet || a.index !== b.index || a.volume !== b.volume) return;
  if (a.additions && b.additions && a.additionSet !== b.additionSet) return;
  return { ...a, additions: a.additions | b.additions, additionSet: a.additions ? a.additionSet : b.additionSet };
}

function findSampleFile(files: Map<string, string>, name: string): string | undefined {
  for (const ext of [".wav", ".ogg", ".mp3"]) {
    const file = files.get(name.toLowerCase() + ext);
    if (file) return file;
  }
}

// Every edge back to "play whatever the timing point says".
function resetHitsounds(map: Beatmap) {
  for (const o of map.hitObjects) {
    // A slider's own bits are its body sound (slide/whistle), which we don't copy.
    if (!isSlider(o)) setHitSound(o, 0);
    // On a slider this also resets the body sampleset, which edges fall back to.
    setHitSample(o, [0, 0, 0, 0, ""]);
    if (isSlider(o)) {
      for (let k = 0; k <= sliderSlides(o); k++) setEdge(o, k, 0, [0, 0]);
    }
  }
}

// Writes `voice` onto `edge`, leaving fields at 0 ("inherit") wherever the timing point
// already gives the right value, so the result reads like a hand-made map.
function writeVoice(map: Beatmap, edge: Edge, voice: Voice, report: CopyReport) {
  const ctx = sampleContextAt(map, edge.time);
  const volume = voice.volume === ctx.volume ? 0 : voice.volume;
  const o = edge.object;

  if (voice.kind === "file") {
    setHitSound(o, 0);
    setHitSample(o, [0, 0, 0, volume, voice.file]);
    return;
  }

  const normal = voice.normalSet === ctx.sampleSet ? 0 : voice.normalSet;
  const addition = voice.additionSet === voice.normalSet ? 0 : voice.additionSet;
  const index = voice.index === ctx.index ? 0 : voice.index;

  if (edge.sliderEdge === undefined) {
    setHitSound(o, voice.additions);
    setHitSample(o, [normal, addition, index, volume, ""]);
    return;
  }

  setEdge(o, edge.sliderEdge, voice.additions, [normal, addition]);
  if (index || volume) {
    report.dropped.push({
      time: edge.time,
      sound: `index ${voice.index}, volume ${voice.volume}`,
      reason: "slider-edge-volume",
    });
  }
}

// The target keeps its own timing and slider velocity, but takes sampleset, index and
// volume from the source. Returns how many greenlines were added.
export function mergeSampleTiming(source: Beatmap, target: Beatmap): number {
  const src = source.timingPoints;
  const firstRed = target.timingPoints.find((p) => p.uninherited);
  if (src.length === 0 || !firstRed) return 0;

  const fallbackSet = defaultSampleSet(source);
  const sourceAt = (time: number) => {
    const p = pointAt(src, time)!;
    return [p.sampleSet || fallbackSet, p.sampleIndex, p.volume] as const;
  };

  const original = target.timingPoints;
  const times = new Set(original.map((p) => p.time));
  const added: TimingPoint[] = [];
  for (const s of src) {
    if (s.time < firstRed.time || times.has(s.time)) continue;
    times.add(s.time);
    const base = pointAt(original, s.time)!;
    const beatLength = base.uninherited ? "-100" : base.fields[1]!;
    added.push({
      ...base,
      time: s.time,
      beatLength: Number(beatLength),
      uninherited: false,
      effects: base.effects & 1, // keep kiai, drop red-line-only flags
      fields: [s.fields[0]!, beatLength, String(base.meter), "0", "0", "0", "0", String(base.effects & 1)],
    });
  }

  for (const p of [...original, ...added]) setSample(p, ...sourceAt(p.time));

  // Stable sort keeps a red line ahead of a greenline at the same time.
  const kept: TimingPoint[] = [];
  for (const p of [...original, ...added].sort((a, b) => a.time - b.time)) {
    const prev = kept.at(-1);
    const redundant =
      prev !== undefined &&
      added.includes(p) &&
      prev.sampleSet === p.sampleSet &&
      prev.sampleIndex === p.sampleIndex &&
      prev.volume === p.volume &&
      (prev.effects & 1) === (p.effects & 1);
    if (!redundant) kept.push(p);
  }

  target.timingPoints = kept;
  return kept.length - original.length;
}

function setSample(p: TimingPoint, sampleSet: number, index: number, volume: number) {
  while (p.fields.length < 8) p.fields.push(p.fields.length === 6 ? "1" : "0");
  // Rewrite a field only when its value changes, so untouched lines stay byte-identical.
  const values = [sampleSet, index, volume];
  values.forEach((value, i) => {
    if (Number(p.fields[3 + i]) !== value) p.fields[3 + i] = String(value);
  });
  p.sampleSet = sampleSet;
  p.sampleIndex = index;
  p.volume = volume;
}
