import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// Browser stand-in for the Rust commands, only active under `vite dev`. Set
// HSTOOL_SONGS to a folder of mapsets to work on the UI without building Tauri.
function devApi(): Plugin {
  const commands: Record<string, (args: any) => unknown> = {
    default_songs_folder: () => process.env.HSTOOL_SONGS ?? null,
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
    recent_mapsets: ({ songs, limit }) =>
      readdirSync(songs)
        .map((name) => join(songs, name))
        .filter((path) => statSync(path).isDirectory())
        .map((path) => {
          const saved = readdirSync(path)
            .filter((f) => f.toLowerCase().endsWith(".osu"))
            .map((f) => statSync(join(path, f)).mtimeMs);
          return { name: basename(path), path, saved: Math.max(0, ...saved) };
        })
        .filter((m) => m.saved > 0)
        .sort((a, b) => b.saved - a.saved)
        .slice(0, limit),
    read_mapset: ({ dir }) => {
      const files = readdirSync(dir).filter((f) => statSync(join(dir, f)).isFile());
      return {
        files,
        osu: files
          .filter((f) => f.toLowerCase().endsWith(".osu"))
          .map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") })),
      };
    },
    read_mapset_media: ({ dir, name }) => {
      if (typeof name !== "string" || /[/\\:]/.test(name) || !/\.(png|jpe?g|webp|wav|ogg)$/i.test(name)) {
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
    write_difficulties: ({ dir, files, stamp }) => {
      const backup = join(tmpdir(), "hitsound-utilities-backups", basename(dir), stamp);
      mkdirSync(backup, { recursive: true });
      for (const f of files) copyFileSync(join(dir, f.name), join(backup, f.name));
      for (const f of files) {
        writeFileSync(join(dir, f.name + ".tmp"), f.text);
        renameSync(join(dir, f.name + ".tmp"), join(dir, f.name));
      }
      return backup;
    },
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
            res.end(Buffer.isBuffer(result) ? result : JSON.stringify(result));
          } catch (e) {
            res.statusCode = 500;
            res.end(String(e));
          }
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), devApi()],
  clearScreen: false,
  server: { port: 5173, strictPort: true },
});
