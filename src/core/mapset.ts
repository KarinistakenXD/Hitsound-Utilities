import { type Beatmap, Mode, modeOf, parseBeatmap, serializeBeatmap, versionOf } from "./beatmap";
import { type CopyOptions, type CopyReport, copyHitsounds } from "./copier";

export interface Difficulty {
  file: string; // file name inside the mapset folder
  text: string; // as read, for backups and change detection
  map: Beatmap;
  stars?: number;
}

export interface CopyResult {
  file: string;
  report: CopyReport;
  text: string; // new file content
  changed: boolean;
}

export function loadDifficulties(files: { name: string; text: string }[]): Difficulty[] {
  return files
    .filter((f) => f.name.toLowerCase().endsWith(".osu"))
    .map((f) => ({ file: f.name, text: f.text, map: parseBeatmap(f.text) }));
}

// The difficulty that most likely holds the hitsounds: one named like "hs", "hitsounds" or
// "keysound", else nothing and the user picks.
export function guessSource(maps: Beatmap[]): number | undefined {
  const i = maps.findIndex((m) => /\b(hs|hitsounds?|keysounds?)\b/i.test(versionOf(m)));
  return i >= 0 ? i : undefined;
}

export const canReceiveHitsounds = (map: Beatmap) => modeOf(map) !== Mode.Taiko;

// Runs the copy on fresh parses, so the loaded difficulties stay untouched and the same
// call serves both the preview and the final write.
export function planCopy(
  source: Difficulty,
  targets: Difficulty[],
  folderFiles: string[],
  options: (target: Beatmap) => CopyOptions,
): CopyResult[] {
  return targets.map((target) => {
    const map = parseBeatmap(target.text);
    const report = copyHitsounds(source.map, map, folderFiles, options(map));
    const text = serializeBeatmap(map);
    return { file: target.file, report, text, changed: text !== target.text };
  });
}
