import { type Beatmap, versionOf } from "./beatmap";

// The difficulty that most likely holds the hitsounds: one named like "hs"/"hitsound",
// else nothing (the user picks).
export function guessSource(maps: Beatmap[]): number | undefined {
  const i = maps.findIndex((m) => /\b(hs|hitsounds?|keysounds?)\b/i.test(versionOf(m)));
  return i >= 0 ? i : undefined;
}
