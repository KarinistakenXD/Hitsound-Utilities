import type { Beatmap } from "./beatmap";
import type { SampleInfo } from "./sample-size";
import { sampleStem } from "./skin-sounds";
import { soundOccurrences } from "./voices";

export type SampleFormat = "wav" | "ogg" | "mp3";
export type FormatCounts = Record<SampleFormat, number>;

/** Formats a mapset's samples can be unified to. MP3 is never offered: it is unrankable on notes. */
export type UnifyTarget = "ogg" | "wav";

export type FormatIssueKind = "mp3-hitsound" | "too-short" | "not-blank-silence" | "empty" | "same-name";
export interface FormatIssue {
  kind: FormatIssueKind;
  files: string[];
}

// Ranking criteria: hitsounds on notes must be at least 25 ms long.
const MIN_HITSOUND_MS = 25;

/** Lowercase sample names played by notes; storyboard-only sounds are left out. */
export function noteSampleStems(maps: Beatmap[]): Set<string> {
  return new Set(maps.flatMap((map) => soundOccurrences(map).filter((sound) => !sound.storyboard).map(({ name }) => name)));
}

export function formatCounts(samples: SampleInfo[]): FormatCounts {
  const counts: FormatCounts = { wav: 0, ogg: 0, mp3: 0 };
  for (const { format } of samples) if (format !== "unknown") counts[format]++;
  return counts;
}

/**
 * The formats worth offering: OGG for WAV-only mapsets, and either rankable format once
 * formats are mixed or any MP3 is present. A single rankable format needs nothing.
 */
export function unifyTargets(counts: FormatCounts): UnifyTarget[] {
  const present = (Object.keys(counts) as SampleFormat[]).filter((format) => counts[format] > 0);
  if (!present.length || (present.length === 1 && present[0] === "ogg")) return [];
  if (present.length === 1 && present[0] === "wav") return ["ogg"];
  return ["ogg", "wav"];
}

/** Sample problems the ranking criteria reject, plus names osu! can't tell apart. */
export function formatIssues(samples: SampleInfo[], noteStems: Set<string>): FormatIssue[] {
  const found = new Map<FormatIssueKind, string[]>();
  const add = (kind: FormatIssueKind, file: string) => found.set(kind, [...found.get(kind) ?? [], file]);
  const onNotes = (file: string) => noteStems.has(sampleStem(file));

  for (const sample of samples) {
    if (sample.format === "mp3" && onNotes(sample.file)) add("mp3-hitsound", sample.file);
    if (!sample.blank && sample.durationMs !== undefined && sample.durationMs < MIN_HITSOUND_MS && onNotes(sample.file)) {
      add("too-short", sample.file);
    }
    if (sample.silent) add("not-blank-silence", sample.file);
    if (sample.size === 0) add("empty", sample.file);
  }
  const byStem = new Map<string, string[]>();
  for (const { file } of samples) byStem.set(sampleStem(file), [...byStem.get(sampleStem(file)) ?? [], file]);
  for (const files of byStem.values()) if (files.length > 1) found.set("same-name", [...found.get("same-name") ?? [], ...files]);

  const order: FormatIssueKind[] = ["mp3-hitsound", "too-short", "not-blank-silence", "empty", "same-name"];
  return order.filter((kind) => found.has(kind)).map((kind) => ({ kind, files: found.get(kind)! }));
}
