import { type Beatmap, Mode, modeOf, parseBeatmap, serializeBeatmap, versionOf } from "./beatmap";
import { type CopyOptions, type CopyReport, copyHitsounds } from "./copier";
import { getEdgeSets, getEdgeSound, getHitSample, getHitSound, isSlider, sliderSlides } from "./hitobjects";
import { storyboardSamples } from "./storyboard";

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

// Prefer explicit names. A standalone key count can break a tie between mania references.
export function guessSource(maps: Beatmap[]): number | undefined {
  const candidates = maps.flatMap((map, index) =>
    /\b(?:hs|(?:hit|key)[ -]*sound(?:s|ed|ing)?)\b/i.test(versionOf(map).replaceAll("_", " ")) ? [index] : []);
  const first = candidates[0];
  if (candidates.length < 2 || candidates.some((index) => modeOf(maps[index]!) !== Mode.Mania)) return first;

  const counts = new Map<number, number>();
  for (const map of maps) {
    const keys = Number(map.difficulty.get("CircleSize"));
    if (modeOf(map) === Mode.Mania && keys > 0) counts.set(keys, (counts.get(keys) ?? 0) + 1);
  }
  const standout = candidates.filter((index) => counts.get(Number(maps[index]!.difficulty.get("CircleSize"))) === 1);
  return standout.length === 1 ? standout[0] : first;
}

export const canReceiveHitsounds = (map: Beatmap) => modeOf(map) !== Mode.Taiko;

/** Whether a difficulty has anything Copy Hitsound would carry over. Volume alone doesn't count. */
function hasHitsounding(map: Beatmap): boolean {
  const sets = new Set(map.timingPoints.map((point) => point.sampleSet));
  if (sets.size > 1 || map.timingPoints.some((point) => point.sampleIndex > 1)) return true;
  if (storyboardSamples(map).length) return true;
  return map.hitObjects.some((object) => {
    const [normal, addition, index, , file] = getHitSample(object);
    if (getHitSound(object) || normal || addition || index || file) return true;
    if (!isSlider(object)) return false;
    for (let edge = 0; edge <= sliderSlides(object); edge++) {
      if (getEdgeSound(object, edge) || getEdgeSets(object, edge).some(Boolean)) return true;
    }
    return false;
  });
}

/**
 * Why Copy Hitsound can't do anything for a mapset: one difficulty has nowhere to copy to,
 * and plain hitnormals throughout have nothing to copy. Null when copying could help.
 */
export function copyBlocker(maps: Beatmap[]): "single" | "silent" | null {
  if (maps.length < 2) return "single";
  return maps.some(hasHitsounding) ? null : "silent";
}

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
