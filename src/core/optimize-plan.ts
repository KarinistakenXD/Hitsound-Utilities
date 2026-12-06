import type { SampleInfo } from "./sample-size";

/** "keep" leaves each Ogg at its own bitrate; a number re-encodes at that kbps. */
export type OggQuality = "keep" | number;

/** Converts every other sample format to one: OGG at a bitrate, or 16-bit WAV. */
export type ConvertTarget = { to: "ogg"; kbps: number } | { to: "wav" } | null;

export interface OptimizeOptions {
  ogg: OggQuality;
  convert: ConvertTarget;
}

export type EncodePlan =
  | { to: "ogg"; kbps: number; output: string }
  | { to: "wav"; output: string }
  | { skip: "not-lower" | "name-taken" };

/** An Ogg's average bitrate in kbps, measured from its size and length. */
export function currentKbps(info: SampleInfo): number | undefined {
  if (info.format !== "ogg" || !info.durationMs) return undefined;
  return Math.round(info.size * 8 / info.durationMs);
}

/**
 * The highest average bitrate among the mapset's OGG samples. Re-encoding at or above it can
 * only make files bigger, so the bitrate choices stop below it.
 */
export function bitrateCeiling(samples: SampleInfo[]): number | undefined {
  const rates = samples.map(currentKbps).filter((kbps): kbps is number => kbps !== undefined);
  return rates.length ? Math.max(...rates) : undefined;
}

/** The presets worth offering under a ceiling: only those that would lower some file. */
export const offeredPresets = (presets: number[], ceiling: number | undefined) =>
  ceiling === undefined ? presets : presets.filter((kbps) => kbps < ceiling);

/** The size of the same audio as a 16-bit WAV, when the length and layout are known. */
export function wavSize(info: SampleInfo): number | undefined {
  if (info.durationMs === undefined || !info.rate || !info.channels) return undefined;
  return 44 + Math.round(info.durationMs * info.rate / 1000) * info.channels * 2;
}

/**
 * What Optimize would do with one sample, or null when the options leave it alone.
 * `files` holds the mapset's lowercase filenames.
 */
export function planEncode(info: SampleInfo, options: OptimizeOptions, files: Set<string>): EncodePlan | null {
  // The blank WAV is what the ranking criteria require for silence, so it stays as it is.
  if (info.format === "unknown" || info.blank) return null;
  const convert = options.convert;
  if (convert && info.format !== convert.to) {
    const output = info.file.replace(/\.(wav|ogg|mp3)$/i, `.${convert.to}`);
    if (files.has(output.toLowerCase())) return { skip: "name-taken" };
    return convert.to === "ogg" ? { to: "ogg", kbps: convert.kbps, output } : { to: "wav", output };
  }
  if (info.format === "ogg" && options.ogg !== "keep") {
    const current = currentKbps(info);
    // Re-encoding at the same or a higher bitrate costs quality and saves nothing.
    if (current !== undefined && options.ogg >= current * 0.95) return { skip: "not-lower" };
    return { to: "ogg", kbps: options.ogg, output: info.file };
  }
  return null;
}

/** One file's own Optimize settings, chosen from its row; `delete` only for deletable files. */
export interface FileOverride {
  options: OptimizeOptions;
  delete?: boolean;
}

/** The settings a file uses: its own when set, otherwise the mapset's. */
export function optionsFor(file: string, options: OptimizeOptions, overrides: Map<string, FileOverride>): OptimizeOptions {
  return overrides.get(file)?.options ?? options;
}

/** The deletable files to delete: the mapset choice, unless a file chose for itself. */
export function deletionsWith(deletable: string[], all: boolean, overrides: Map<string, FileOverride>): string[] {
  return deletable.filter((file) => overrides.get(file)?.delete ?? all);
}
