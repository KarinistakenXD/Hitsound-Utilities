import type { Beatmap } from "./beatmap";
import { isHold, isSpinner } from "./hitobjects";
import { isSampleUsed } from "./sample-size";
import { sampleStem } from "./skin-sounds";

const MB = 1_000_000;

/**
 * The longest mapped span in the mapset, from a difficulty's first object to its last end, in
 * milliseconds. Sliders count to their start, so the result can be slightly short.
 */
export function mappedLength(maps: Beatmap[]): number {
  let longest = 0;
  for (const map of maps) {
    const objects = map.hitObjects;
    if (!objects.length) continue;
    const start = Math.min(...objects.map(({ time }) => time));
    const end = Math.max(...objects.map((object) => {
      if (isSpinner(object)) return Number(object.fields[5]) || object.time;
      if (isHold(object)) return Number(object.fields[5]?.split(":")[0]) || object.time;
      return object.time;
    }));
    longest = Math.max(longest, end - start);
  }
  return longest;
}

/**
 * The beatmap submission limit: 5 MB plus 10 MB per minute of length, at most 100 MB on
 * osu!stable and 200 MB on lazer. The website doesn't define length, so this uses the mapped
 * length and is an estimate.
 */
export function uploadLimit(lengthMs: number) {
  const allowed = 5 * MB + Math.round((10 * MB * lengthMs) / 60_000);
  return { stable: Math.min(allowed, 100 * MB), lazer: Math.min(allowed, 200 * MB) };
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Unused samples that are safe to delete: no difficulty plays them, and no difficulty or
 * storyboard text names them under any sample extension. Anything named stays, with where.
 */
export function unusedDeletions<T extends { file: string }>(rows: T[], used: Set<string>, texts: { name: string; text: string }[]) {
  const deletable: T[] = [];
  const kept: { file: string; in: string }[] = [];
  for (const row of rows) {
    if (isSampleUsed(row.file, used)) continue;
    const named = new RegExp(`(^|[^\\w-])${escape(sampleStem(row.file))}\\.(wav|ogg|mp3)\\b`, "i");
    const where = texts.find(({ text }) => named.test(text));
    if (where) kept.push({ file: row.file, in: where.name });
    else deletable.push(row);
  }
  return { deletable, kept };
}
