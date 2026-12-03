import init, { Beatmap, Difficulty } from "rosu-pp-js";
import wasmUrl from "rosu-pp-js/rosu_pp_js_bg.wasm?url";
import type { Difficulty as MapsetDifficulty } from "../core/mapset";

let ready: ReturnType<typeof init> | undefined;

export async function rateDifficulties(diffs: MapsetDifficulty[]): Promise<MapsetDifficulty[]> {
  await (ready ??= init({ module_or_path: wasmUrl }));
  const calculator = new Difficulty({ lazer: false });
  try {
    return diffs.map((difficulty) => {
      let map: Beatmap | undefined;
      try {
        map = new Beatmap(difficulty.text);
        if (map.isSuspicious()) return difficulty;
        const result = calculator.calculate(map);
        try {
          return Number.isFinite(result.stars) && result.stars > 0 ? { ...difficulty, stars: result.stars } : difficulty;
        } finally {
          result.free();
        }
      } catch {
        return difficulty;
      } finally {
        map?.free();
      }
    });
  } finally {
    calculator.free();
  }
}
