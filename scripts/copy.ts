// Command-line hitsound copy, mostly for checking the core against real mapsets.
//   npx tsx scripts/copy.ts <mapset folder> [--source <difficulty name>] [--write]
// --write replaces the files without a backup; keep your own copy.
import { readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { versionOf } from "../src/core/beatmap";
import { defaultOptions } from "../src/core/copier";
import { canReceiveHitsounds, guessSource, loadDifficulties, planCopy } from "../src/core/mapset";

const [dir, ...args] = process.argv.slice(2);
if (!dir) {
  console.error("usage: copy.ts <mapset folder> [--source <difficulty name>] [--write]");
  process.exit(1);
}

const files = readdirSync(dir);
const diffs = loadDifficulties(
  files.map((name) => ({ name, text: name.endsWith(".osu") ? readFileSync(join(dir, name), "utf8") : "" })),
);
const sourceName = args.includes("--source") ? args[args.indexOf("--source") + 1] : undefined;
const sourceIndex = sourceName
  ? diffs.findIndex((d) => versionOf(d.map) === sourceName)
  : guessSource(diffs.map((d) => d.map));
const source = sourceIndex === undefined ? undefined : diffs[sourceIndex];
if (!source) {
  console.error("No source difficulty found; pass --source <difficulty name>.");
  process.exit(1);
}

console.log(`source: [${versionOf(source.map)}]`);
const targets = diffs.filter((d) => d !== source && canReceiveHitsounds(d.map));
for (const result of planCopy(source, targets, files, defaultOptions)) {
  const { placed, storyboarded, dropped, timingPointsAdded } = result.report;
  console.log(
    `${result.file}: placed ${placed}, storyboard ${storyboarded}, dropped ${dropped.length}, greenlines +${timingPointsAdded}`,
  );
  if (args.includes("--write") && result.changed) {
    const path = join(dir, result.file);
    // Write next to the file and rename over it: this replaces a hardlink instead of
    // writing through it into osu!lazer's file store.
    writeFileSync(path + ".tmp", result.text);
    renameSync(path + ".tmp", path);
  }
}
