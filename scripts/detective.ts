import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { timestamp } from "../src/app/format";
import { Mode, modeOf, versionOf } from "../src/core/beatmap";
import { driftGroups, missingSampleFiles } from "../src/core/detective";
import { guessSource, loadDifficulties } from "../src/core/mapset";

const usage = "usage: npm run detective -- <mapset folder> [--source <difficulty name>] [--details]";

function run(args: string[]) {
  if (args.length === 1 && args[0] === "--help") {
    console.log(usage);
    return;
  }
  const [dir, ...options] = args;
  if (!dir || dir.startsWith("--")) throw new Error(usage);

  let sourceName: string | undefined;
  let details = false;
  while (options.length) {
    const flag = options.shift();
    if (flag === "--details" && !details) {
      details = true;
    } else if (flag === "--source" && sourceName === undefined && options[0] && !options[0].startsWith("--")) {
      sourceName = options.shift();
    } else {
      throw new Error(usage);
    }
  }

  const folder = resolve(dir);
  const osuFiles = readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".osu"))
    .map((entry) => entry.name)
    .sort();
  if (!osuFiles.length) throw new Error("No .osu files found. Pass the folder for one mapset.");
  const diffs = loadDifficulties(osuFiles.map((name) => ({ name, text: readFileSync(join(folder, name), "utf8") })));
  const versions = diffs.map((difficulty) => versionOf(difficulty.map));
  const sourceIndex = sourceName === undefined
    ? guessSource(diffs.map((difficulty) => difficulty.map))
    : versions.indexOf(sourceName);
  const source = sourceIndex === undefined ? undefined : diffs[sourceIndex];
  if (!source) throw new Error(`Choose a reference with --source. Available difficulties: ${versions.join(", ")}`);
  if (versions.indexOf(versionOf(source.map)) !== versions.lastIndexOf(versionOf(source.map))) {
    throw new Error("The reference difficulty name occurs in multiple .osu files. Make the names distinct first.");
  }

  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)));
  const sourceMode = modeOf(source.map);
  console.log(`Reference: [${versionOf(source.map)}]`);
  const soundLabel = (sound: { name: string; volume: number; targetNoteCount?: number }) =>
    `${sound.name} @ ${sound.volume}%${sound.targetNoteCount ? ` · ${sound.targetNoteCount} target ${sound.targetNoteCount === 1 ? "note" : "notes"}` : ""}`;
  function printGroup<T extends { time: number }>(label: string, issues: T[], format: (issue: T) => string) {
    console.log(`  ${label}: ${issues.length}`);
    const limit = details ? issues.length : 5;
    for (const issue of issues.slice(0, limit)) console.log(`    ${timestamp(issue.time)}  ${format(issue)}`);
    if (issues.length > limit) console.log(`    … ${issues.length - limit} more (use --details)`);
  }

  for (const difficulty of diffs) {
    const { map } = difficulty;
    console.log(`\n[${versionOf(map)}]${difficulty === source ? " (reference)" : ""}`);
    if (difficulty !== source) {
      if (modeOf(map) !== sourceMode) {
        console.log("  Drift comparison skipped (different mode).");
      } else if (sourceMode === Mode.Taiko) {
        console.log("  Drift comparison skipped (taiko).");
      } else {
        for (const { label, sounds } of driftGroups(source.map, map)) printGroup(label, sounds, soundLabel);
      }
    }
    printGroup("Missing named files", missingSampleFiles(map, files), (issue) => issue.file);
  }
}

try {
  run(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
