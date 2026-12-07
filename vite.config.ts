import {
  closeSync, existsSync, lstatSync, openSync, readdirSync, readFileSync, readSync,
  realpathSync, renameSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import type { DifficultyWrite } from "./src/app/backend";
import appConfig from "./src-tauri/tauri.conf.json" with { type: "json" };

// Browser stand-in for the Rust commands, only active under `vite dev`. Set
// HSTOOL_SONGS to a folder of mapsets to work on the UI without building Tauri.
function devApi(): Plugin {
  const commands: Record<string, (args: any) => unknown> = {
    default_songs_folder: () => process.env.HSTOOL_SONGS ?? null,
    online_mapset_status: () => null,
    latest_release: () => ({ installed: appConfig.version, latest: null, updateAvailable: false }),
    resolve_songs_folder: ({ path }) => {
      if (typeof path !== "string" || !isAbsolute(path) || !existsSync(path) || !statSync(path).isDirectory()) {
        throw new Error("That folder is unavailable. Choose your osu!stable folder or its Songs folder.");
      }
      const folder = realpathSync(path);
      for (let parent = folder; ; parent = dirname(parent)) {
        if (existsSync(join(parent, "client.realm"))) {
          throw new Error("osu!lazer storage is not supported. Choose your osu!stable Songs folder.");
        }
        if (dirname(parent) === parent) break;
      }
      const songs = join(folder, "Songs");
      if (existsSync(songs) && statSync(songs).isDirectory()) return songs;
      if (basename(folder).toLowerCase() === "songs" || (commands.recent_mapsets!({ songs: folder, limit: 1 }) as unknown[]).length) {
        return folder;
      }
      throw new Error("No Songs folder or mapset subfolders found. Choose the osu!stable installation or its Songs folder.");
    },
    recent_mapsets: ({ songs, limit, includeHeaders }) =>
      readdirSync(songs).map((name) => scanMapset(join(songs, name), includeHeaders))
        .filter((mapset) => mapset !== undefined)
        .sort((a, b) => b.saved - a.saved)
        .slice(0, limit ?? undefined),
    mapset_headers: ({ songs, names }) => {
      if (!Array.isArray(names) || names.length > 48 || names.some((name) =>
        typeof name !== "string" || !name || name === "." || name === ".." || /[/\\:\0]/.test(name))) {
        throw new Error("Choose up to 48 direct Songs subfolders.");
      }
      return names.map((name) => scanMapset(join(songs, name), true)).filter((mapset) => mapset !== undefined);
    },
    read_mapset: ({ dir }) => {
      const files = readdirSync(dir).filter((f) => statSync(join(dir, f)).isFile());
      return {
        files,
        osu: files
          .filter((f) => f.toLowerCase().endsWith(".osu"))
          .map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") })),
        osb: files
          .filter((f) => f.toLowerCase().endsWith(".osb"))
          .map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") })),
      };
    },
    mapset_size: ({ dir }) => folderSize(dir),
    lazer_edit_folders: () => readdirSync(tmpdir(), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && /^[0-9a-f]{64}$/i.test(entry.name))
      .map((entry) => scanMapset(join(tmpdir(), entry.name), true))
      .filter((mapset) => mapset !== undefined)
      .map((mapset) => ({ ...mapset, bytes: folderSize(mapset.path) }))
      .sort((a, b) => b.saved - a.saved),
    read_mapset_media: ({ dir, name }) => {
      if (typeof name !== "string" || /[/\\:]/.test(name) || !/\.(png|jpe?g|webp|wav|ogg|mp3)$/i.test(name)) {
        throw new Error("Choose an image or sample file in the mapset folder.");
      }
      const root = realpathSync(dir);
      const file = realpathSync(join(root, name));
      const meta = statSync(file);
      if (dirname(file) !== root || !meta.isFile() || meta.size > 16 * 1024 * 1024) {
        throw new Error("Media must be a file no larger than 16 MiB in the mapset folder.");
      }
      return readFileSync(file);
    },
    write_difficulties: ({ dir, files, stamp }) => writePreview(dir, files, stamp),
  };

  return {
    name: "dev-api",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/dev-api", (req, res) => {
        let body = "";
        req.on("data", (chunk) => (body += chunk));
        req.on("end", () => {
          try {
            const command = commands[req.url!.slice(1)];
            if (!command) throw new Error(`unknown command ${req.url}`);
            const result = command(JSON.parse(body || "{}"));
            res.setHeader("Content-Type", Buffer.isBuffer(result) ? "application/octet-stream" : "application/json");
            res.end(Buffer.isBuffer(result) ? result : JSON.stringify(result ?? null));
          } catch (e) {
            res.statusCode = 500;
            res.end(String(e));
          }
        });
      });
    },
  };
}

function checkOriginal(target: string, file: DifficultyWrite) {
  if (!lstatSync(target, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`${file.name} is no longer a regular .osu file.`);
  }
  if (!readFileSync(target).equals(Buffer.from(file.expected))) {
    throw new Error(`${file.name} changed after the preview. Reload the mapset and review the copy again.`);
  }
}

function replacePreviewDifficulty(target: string, file: DifficultyWrite, stamp: string) {
  const temp = join(dirname(target), `.hitsound-${stamp}.tmp`);
  const handle = openSync(temp, "wx");
  try {
    try {
      writeFileSync(handle, file.text);
    } finally {
      closeSync(handle);
    }
    checkOriginal(target, file);
    renameSync(temp, target);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}

function writePreview(dir: string, files: DifficultyWrite[], stamp: string) {
  if (!isAbsolute(dir) || !statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error("The mapset folder is unavailable.");
  }
  if (!/^[a-z\d-]+$/i.test(stamp)) throw new Error("Invalid write timestamp.");
  const targets = new Set<string>();
  for (const file of files) {
    if (!/\.osu$/i.test(file.name) || /[/\\:]/.test(file.name)) {
      throw new Error("Copy targets must be .osu files in the mapset folder.");
    }
    const target = join(dir, file.name);
    checkOriginal(target, file);
    const canonical = realpathSync(target);
    if (targets.has(canonical)) throw new Error(`Duplicate copy target: ${file.name}`);
    targets.add(canonical);
  }

  for (const [applied, file] of files.entries()) {
    const target = join(dir, file.name);
    try {
      replacePreviewDifficulty(target, file, stamp);
    } catch (error) {
      throw new Error(`${String(error)} Updated ${applied} of ${files.length} difficulties.`);
    }
  }
}

function folderSize(dir: string): number {
  return readdirSync(dir, { withFileTypes: true }).reduce((total, entry) =>
    total + (entry.isDirectory() ? folderSize(join(dir, entry.name)) : entry.isFile() ? statSync(join(dir, entry.name)).size : 0), 0);
}

function scanMapset(path: string, includeHeaders: boolean) {
  try {
    const files = readdirSync(path, { withFileTypes: true }).filter((entry) => entry.isFile());
    const charts = files.filter(({ name }) => /\.osu$/i.test(name)).map(({ name }) => join(path, name));
    const saved = Math.max(0, ...charts.map((file) => statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0));
    if (!saved) return undefined;
    return {
      name: basename(path), path, saved,
      headers: includeHeaders ? charts.map(readHeader).filter((header) => header !== undefined) : undefined,
      images: includeHeaders ? files.map(({ name }) => name).filter((name) => /\.(png|jpe?g|webp)$/i.test(name)) : undefined,
    };
  } catch {
    return undefined;
  }
}

function readHeader(path: string) {
  let file: number | undefined;
  try {
    file = openSync(path, "r");
    const bytes = Buffer.alloc(8192);
    return bytes.toString("utf8", 0, readSync(file, bytes)).split(/\r?\n\[(?:TimingPoints|HitObjects)\]\s*/i, 1)[0]!;
  } catch {
    return undefined;
  } finally {
    if (file !== undefined) closeSync(file);
  }
}

export default defineConfig({
  plugins: [react(), devApi()],
  clearScreen: false,
  server: { port: 5173, strictPort: true },
});
