// Lossless .osu reader/writer. Only [TimingPoints] and [HitObjects] are parsed into
// fields; every other line is kept verbatim so a round trip changes nothing.

export enum Mode {
  Standard = 0,
  Taiko = 1,
  Catch = 2,
  Mania = 3,
}

export interface TimingPoint {
  time: number;
  beatLength: number;
  meter: number;
  sampleSet: number;
  sampleIndex: number;
  volume: number;
  uninherited: boolean;
  effects: number;
  // Original comma-separated fields; untouched fields are written back as-is.
  fields: string[];
}

export interface HitObject {
  time: number;
  type: number;
  fields: string[];
}

export interface Beatmap {
  bom: boolean;
  eol: string;
  background?: string;
  // Raw lines around the two parsed blocks: `head` ends with "[TimingPoints]", `middle`
  // runs from after the last timing point through "[HitObjects]", `tail` is the rest.
  head: string[];
  middle: string[];
  tail: string[];
  general: Map<string, string>;
  metadata: Map<string, string>;
  difficulty: Map<string, string>;
  timingPoints: TimingPoint[];
  hitObjects: HitObject[];
}

export function parseBeatmap(text: string): Beatmap {
  const bom = text.startsWith("\uFEFF");
  if (bom) text = text.slice(1);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);

  const map: Beatmap = {
    bom,
    eol,
    head: [],
    middle: [],
    tail: [],
    general: new Map(),
    metadata: new Map(),
    difficulty: new Map(),
    timingPoints: [],
    hitObjects: [],
  };

  // Non-entry lines inside a parsed section (blank lines, comments) are moved after the
  // block. osu! only writes them at the end of a section, so files it saved round-trip
  // byte for byte.
  let section = "";
  let bucket = map.head;
  for (const line of lines) {
    const header = /^\[(\w+)\]\s*$/.exec(line);
    if (header) {
      bucket.push(line);
      section = header[1]!;
      if (section === "TimingPoints") bucket = map.middle;
      if (section === "HitObjects") bucket = map.tail;
      continue;
    }

    const isEntry = line.trim() !== "" && !line.startsWith("//");
    if (section === "TimingPoints" && isEntry) {
      map.timingPoints.push(parseTimingPoint(line));
      continue;
    }
    if (section === "HitObjects" && isEntry) {
      map.hitObjects.push(parseHitObject(line));
      continue;
    }
    if (section === "Events" && map.background === undefined) {
      map.background = /^\s*(?:0|Background)\s*,\s*0\s*,\s*"([^"]+)"\s*(?:,|$)/i.exec(line)?.[1];
    }

    const kv = /^([A-Za-z]+)\s*:\s*(.*)$/.exec(line);
    const settings =
      section === "General"
        ? map.general
        : section === "Metadata"
          ? map.metadata
          : section === "Difficulty"
            ? map.difficulty
            : undefined;
    if (kv && settings) settings.set(kv[1]!, kv[2]!.trim());
    bucket.push(line);
  }
  return map;
}

export function serializeBeatmap(map: Beatmap): string {
  const out = [
    ...map.head,
    ...map.timingPoints.map((p) => p.fields.join(",")),
    ...map.middle,
    ...map.hitObjects.map((o) => o.fields.join(",")),
    ...map.tail,
  ];
  return (map.bom ? "\uFEFF" : "") + out.join(map.eol);
}

export function parseTimingPoint(line: string): TimingPoint {
  const fields = line.split(",");
  const num = (i: number, fallback: number) => (fields[i] === undefined ? fallback : Number(fields[i]));
  return {
    time: num(0, 0),
    beatLength: num(1, 0),
    meter: num(2, 4),
    sampleSet: num(3, 0),
    sampleIndex: num(4, 0),
    volume: num(5, 100),
    uninherited: num(6, 1) === 1,
    effects: num(7, 0),
    fields,
  };
}

export function parseHitObject(line: string): HitObject {
  const fields = line.split(",");
  return { time: Number(fields[2]), type: Number(fields[3]), fields };
}

export function modeOf(map: Beatmap): Mode {
  return Number(map.general.get("Mode") ?? 0) as Mode;
}

export function versionOf(map: Beatmap): string {
  return map.metadata.get("Version") ?? "";
}
