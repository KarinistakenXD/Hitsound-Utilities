// The four file operations the UI needs, implemented by the Rust side (src-tauri).
// In a plain browser (`npm run dev` without Tauri) the same calls go to a small dev
// server in vite.config.ts, so the UI can be worked on and tested in any browser.
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";

export interface MapsetFolder {
  name: string;
  path: string;
  saved: number;
}

export interface MapsetFiles {
  files: string[];
  osu: { name: string; text: string }[];
}

const inTauri = "__TAURI_INTERNALS__" in window;

async function call<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  if (inTauri) return invoke<T>(command, args);
  const res = await fetch(`/dev-api/${command}`, { method: "POST", body: JSON.stringify(args) });
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<T>;
}

export const defaultSongsFolder = () => call<string | null>("default_songs_folder");

export const recentMapsets = (songs: string, limit = 30) => call<MapsetFolder[]>("recent_mapsets", { songs, limit });

export const readMapset = (dir: string) => call<MapsetFiles>("read_mapset", { dir });

export const writeDifficulties = (dir: string, files: { name: string; text: string }[]) =>
  call<string>("write_difficulties", { dir, files, stamp: new Date().toISOString().replace(/[:.]/g, "-") });

export async function pickFolder(title: string): Promise<string | null> {
  if (!inTauri) return window.prompt(title);
  const picked = await open({ directory: true, title });
  return typeof picked === "string" ? picked : null;
}
