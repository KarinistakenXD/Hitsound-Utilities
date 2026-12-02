import type { Beatmap, HitObject } from "./beatmap";
import { beatLengthAt, velocityAt } from "./timing";

export enum ObjectType {
  Circle = 1,
  Slider = 2,
  Spinner = 8,
  Hold = 128,
}

export const isSlider = (o: HitObject) => (o.type & ObjectType.Slider) !== 0;
export const isSpinner = (o: HitObject) => (o.type & ObjectType.Spinner) !== 0;
export const isHold = (o: HitObject) => (o.type & ObjectType.Hold) !== 0;

// normalSet:additionSet:index:volume:filename
export type HitSample = [normal: number, addition: number, index: number, volume: number, file: string];

export function parseHitSample(text: string | undefined): HitSample {
  const [n = "0", a = "0", i = "0", v = "0", ...file] = (text ?? "").split(":");
  return [Number(n) || 0, Number(a) || 0, Number(i) || 0, Number(v) || 0, file.join(":")];
}

export const formatHitSample = (s: HitSample) => s.join(":");

// Where the hitSample lives differs per object type; holds glue it to the end time.
function sampleField(o: HitObject): number {
  if (isSlider(o)) return 10;
  if (isSpinner(o)) return 6;
  return 5;
}

export function getHitSample(o: HitObject): HitSample {
  const raw = o.fields[sampleField(o)];
  if (isHold(o)) return parseHitSample(raw?.slice(raw.indexOf(":") + 1));
  return parseHitSample(raw);
}

export function setHitSample(o: HitObject, sample: HitSample) {
  const i = sampleField(o);
  if (isSlider(o)) ensureEdgeFields(o);
  if (isHold(o)) {
    const end = (o.fields[5] ?? "").split(":")[0];
    o.fields[5] = `${end}:${formatHitSample(sample)}`;
  } else {
    while (o.fields.length < i) o.fields.push("");
    o.fields[i] = formatHitSample(sample);
  }
}

export const getHitSound = (o: HitObject) => Number(o.fields[4]) || 0;
export const setHitSound = (o: HitObject, bits: number) => {
  o.fields[4] = String(bits);
};

export const sliderSlides = (o: HitObject) => Number(o.fields[6]) || 1;

// Sliders may omit edgeSounds/edgeSets/hitSample; fill them in before editing one edge.
function ensureEdgeFields(o: HitObject) {
  const edges = sliderSlides(o) + 1;
  if (o.fields.length < 9)
    o.fields[8] = Array(edges)
      .fill(o.fields[4] ?? "0")
      .join("|");
  if (o.fields.length < 10) o.fields[9] = Array(edges).fill("0:0").join("|");
  if (o.fields.length < 11) o.fields[10] = "0:0:0:0:";
}

export function getEdgeSound(o: HitObject, edge: number): number {
  const list = o.fields[8];
  // Without edgeSounds, every edge uses the object's own hitsound bits.
  if (list === undefined) return getHitSound(o);
  return Number(list.split("|")[edge]) || 0;
}

export function getEdgeSets(o: HitObject, edge: number): [number, number] {
  const [n = "0", a = "0"] = (o.fields[9]?.split("|")[edge] ?? "0:0").split(":");
  return [Number(n) || 0, Number(a) || 0];
}

export function setEdge(o: HitObject, edge: number, bits: number, sets: [number, number]) {
  ensureEdgeFields(o);
  const sounds = o.fields[8]!.split("|");
  const setList = o.fields[9]!.split("|");
  sounds[edge] = String(bits);
  setList[edge] = sets.join(":");
  o.fields[8] = sounds.join("|");
  o.fields[9] = setList.join("|");
}

export function sliderEdgeTimes(map: Beatmap, o: HitObject): number[] {
  const length = Number(o.fields[7]) || 0;
  const multiplier = Number(map.difficulty.get("SliderMultiplier") ?? 1.4);
  const velocity = multiplier * 100 * velocityAt(map.timingPoints, o.time);
  const span = (length / velocity) * beatLengthAt(map.timingPoints, o.time);
  return Array.from({ length: sliderSlides(o) + 1 }, (_, k) => o.time + k * span);
}

export function maniaColumn(o: HitObject, keys: number): number {
  return Math.min(keys - 1, Math.max(0, Math.floor((Number(o.fields[0]) * keys) / 512)));
}
