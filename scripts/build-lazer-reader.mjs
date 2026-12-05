import { execFileSync } from "node:child_process";
import { chmodSync, copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const runtimes = {
  "x86_64-pc-windows-msvc": "win-x64",
  "x86_64-pc-windows-gnu": "win-x64",
  "x86_64-unknown-linux-gnu": "linux-x64",
  "aarch64-apple-darwin": "osx-arm64",
  "x86_64-apple-darwin": "osx-x64",
};

const target = process.argv[2] ?? execFileSync("rustc", ["--print", "host-tuple"], { encoding: "utf8" }).trim();
const runtime = runtimes[target];
if (!runtime) throw new Error(`No osu!lazer reader build is configured for ${target}.`);

const project = "lazer-reader";
const output = join(project, "obj", "publish", runtime);
execFileSync("dotnet", [
  "publish", join(project, "LazerReader.csproj"), "--configuration", "Release",
  "--runtime", runtime, "--self-contained", "true", "--output", output,
], { stdio: "inherit" });

const binaries = join("src-tauri", "binaries");
const notices = join(binaries, "lazer-reader-notices");
mkdirSync(notices, { recursive: true });
const exe = runtime.startsWith("win-") ? ".exe" : "";
const binary = join(binaries, `lazer-reader-${target}${exe}`);
copyFileSync(join(output, `lazer-reader${exe}`), binary);
if (!exe) chmodSync(binary, 0o755);

const assets = JSON.parse(readFileSync(join(project, "obj", "project.assets.json"), "utf8"));
const packages = assets.project.restore.packagesPath;
const runtimePackage = assets.project.frameworks["net10.0"].downloadDependencies
  .find(({ name }) => name.toLowerCase() === `microsoft.netcore.app.runtime.${runtime}`);
const runtimeVersion = runtimePackage.version.slice(1).split(",")[0];
const runtimeDir = join(packages, runtimePackage.name.toLowerCase(), runtimeVersion);
copyFileSync(join(runtimeDir, "LICENSE.TXT"), join(notices, "dotnet-LICENSE.txt"));
copyFileSync(join(runtimeDir, "THIRD-PARTY-NOTICES.TXT"), join(notices, "dotnet-THIRD-PARTY-NOTICES.txt"));
const bson = Object.keys(assets.libraries).find((name) => name.startsWith("MongoDB.Bson/"));
copyFileSync(join(packages, bson.toLowerCase(), "LICENSE.md"), join(notices, "MongoDB.Bson-LICENSE.md"));
for (const file of ["Realm-LICENSE.txt", "Remotion.Linq-LICENSE.txt"]) {
  copyFileSync(join(project, "licenses", file), join(notices, file));
}
