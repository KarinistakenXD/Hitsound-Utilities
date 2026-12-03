// File operations for the UI, implemented by the Rust side (src-tauri).
// In a plain browser (`npm run dev` without Tauri) the same calls go to a small dev
// server in vite.config.ts, so the UI can be worked on and tested in any browser.
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";

export interface MapsetFolder {
  name: string;
  path: string;
  saved: number;
  headers?: string[];
}

export interface MapsetFiles {
  files: string[];
  osu: { name: string; text: string }[];
}

export interface DifficultyWrite {
  name: string;
  text: string;
  expected: string;
}

export const inTauri = "__TAURI_INTERNALS__" in window;

async function call<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
  if (inTauri) return invoke<T>(command, args);
  const res = await fetch(`/dev-api/${command}`, { method: "POST", body: JSON.stringify(args) });
  if (!res.ok) throw new Error(await res.text());
  return res.json() as Promise<T>;
}

export const defaultSongsFolder = () => call<string | null>("default_songs_folder");

export const resolveSongsFolder = (path: string) => call<string>("resolve_songs_folder", { path });

export const recentMapsets = (songs: string, includeHeaders = false) =>
  call<MapsetFolder[]>("recent_mapsets", { songs, includeHeaders });

export const readMapset = (dir: string) => call<MapsetFiles>("read_mapset", { dir });

export async function readMapsetMedia(dir: string, name: string): Promise<ArrayBuffer> {
  if (inTauri) return invoke<ArrayBuffer>("read_mapset_media", { dir, name });
  const res = await fetch("/dev-api/read_mapset_media", { method: "POST", body: JSON.stringify({ dir, name }) });
  if (!res.ok) throw new Error(await res.text());
  return res.arrayBuffer();
}

export async function revealMapsetFile(dir: string, name?: string) {
  if (!inTauri) throw new Error("Opening the mapset folder is available in the desktop app.");
  await invoke("reveal_mapset_file", { dir, name: name ?? null });
}

export const writeDifficulties = (dir: string, files: DifficultyWrite[]) =>
  call<string>("write_difficulties", { dir, files, stamp: new Date().toISOString().replace(/[:.]/g, "-") });

export async function pickFolder(title: string): Promise<string | null> {
  if (!inTauri) return window.prompt(title);
  const picked = await open({ directory: true, title });
  return typeof picked === "string" ? picked : null;
}

export async function toggleFullscreen() {
  const window = getCurrentWindow();
  await window.setFullscreen(!(await window.isFullscreen()));
}
