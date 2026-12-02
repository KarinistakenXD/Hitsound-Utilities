import { mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// Browser stand-in for the Rust commands, only active under `vite dev`. Set
// HSTOOL_SONGS to a folder of mapsets to work on the UI without building Tauri.
function devApi(): Plugin {
  const commands: Record<string, (args: any) => unknown> = {
    default_songs_folder: () => process.env.HSTOOL_SONGS ?? null,
    recent_mapsets: ({ songs, limit }) =>
      readdirSync(songs)
        .map((name) => join(songs, name))
        .filter((path) => statSync(path).isDirectory())
        .map((path) => {
          const saved = readdirSync(path)
            .filter((f) => f.endsWith(".osu"))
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
          .filter((f) => f.endsWith(".osu"))
          .map((name) => ({ name, text: readFileSync(join(dir, name), "utf8") })),
      };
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
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify(command(JSON.parse(body || "{}"))));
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
