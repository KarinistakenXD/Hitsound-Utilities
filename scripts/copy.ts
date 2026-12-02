// Command-line hitsound copy, mostly for checking the core against real mapsets.
//   npx tsx scripts/copy.ts <mapset folder> [--source <version>] [--write]
import { readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Mode, modeOf, parseBeatmap, serializeBeatmap, versionOf } from "../src/core/beatmap";
import { copyHitsounds, defaultOptions } from "../src/core/copier";
import { guessSource } from "../src/core/mapset";

const [dir, ...rest] = process.argv.slice(2);
if (!dir) {
  console.error("usage: copy.ts <mapset folder> [--source <version>] [--write]");
  process.exit(1);
}
const flag = (name: string) => rest[rest.indexOf(name) + 1];
const files = readdirSync(dir);
const diffs = files
  .filter((f) => f.endsWith(".osu"))
  .map((file) => ({ file, map: parseBeatmap(readFileSync(join(dir, file), "utf8")) }));

const source = rest.includes("--source")
  ? diffs.find((d) => versionOf(d.map) === flag("--source"))
  : guessSource(diffs.map((d) => d.map)) !== undefined
    ? diffs[guessSource(diffs.map((d) => d.map))!]
    : undefined;
if (!source) {
  console.error("No source difficulty found; pass --source <version>.");
  process.exit(1);
}
console.log(`source: [${versionOf(source.map)}]`);

for (const target of diffs) {
  if (target === source) continue;
  const name = `[${versionOf(target.map)}]`;
  if (modeOf(target.map) === Mode.Taiko) {
    console.log(`${name} skipped (taiko)`);
    continue;
  }
  const report = copyHitsounds(source.map, target.map, files, defaultOptions(target.map));
  console.log(
    `${name} placed ${report.placed}, storyboard ${report.storyboarded}, ` +
      `dropped ${report.dropped.length}, greenlines +${report.timingPointsAdded}`,
  );
  if (rest.includes("--write")) {
    const path = join(dir, target.file);
    writeFileSync(path + ".tmp", serializeBeatmap(target.map));
    renameSync(path + ".tmp", path);
  }
}
