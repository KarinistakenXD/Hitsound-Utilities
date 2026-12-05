// File operations for the UI, implemented by the Rust side (src-tauri).
// In a plain browser (`npm run dev` without Tauri) the same calls go to a small dev
// server in vite.config.ts, so the UI can be worked on and tested in any browser.
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import type { Mode } from "../core/beatmap";

export interface MapsetFolder {
  name: string;
  path: string;
  saved: number;
  headers?: string[];
  images?: string[];
  osuNames?: string[];
}

export interface MapsetFiles {
  files: string[];
  osu: { name: string; text: string }[];
}

export interface LazerMapset extends MapsetFiles {
  id: string;
  session: number;
  reference: string | null;
}

export interface LazerCatalogMapset {
  id: string;
  title: string;
  artist: string;
  mapper: string | null;
  saved: number;
  modes: Mode[];
  search: string;
  coverHash: string | null;
}

export interface LazerCatalog {
  session: number;
  mapsets: LazerCatalogMapset[];
}

export type LazerMapsetRequest = { localId: string } | { beatmapId: number; setId: number };

export interface DifficultyWrite {
  name: string;
  text: string;
  expected: string;
}

export type OnlineMapsetStatus = "ranked" | "approved" | "qualified" | "pending" | "wip" | "loved" | "graveyard";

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
export const mapsetHeaders = (songs: string, names: string[]) =>
  call<MapsetFolder[]>("mapset_headers", { songs, names });
export const onlineMapsetStatus = (setId?: number, beatmapId?: number) =>
  call<OnlineMapsetStatus | null>("online_mapset_status", { setId, beatmapId });
export const activeEditorFile = (songs: string) => invoke<string | null>("active_editor_file", { songs });

export const readMapset = (dir: string) => call<MapsetFiles>("read_mapset", { dir });

export const resolveLazerLibrary = (folder: string | null) =>
  invoke<string>("resolve_lazer_library", { folder });

export const listLazerMapsets = (folder: string) =>
  invoke<LazerCatalog>("list_lazer_mapsets", { folder });

export const openLazerMapset = (folder: string | null, selection: LazerMapsetRequest) =>
  invoke<LazerMapset>("open_lazer_mapset", { folder, ...selection });

export const readLazerCover = (session: number, id: string) =>
  invoke<ArrayBuffer>("read_lazer_cover", { session, id });

export const readLazerMedia = (session: number, name: string) =>
  invoke<ArrayBuffer>("read_lazer_media", { session, name });

export interface ReleaseCheck {
  installed: string;
  latest: string | null;
  updateAvailable: boolean;
}

const projectLinks = {
  repository: "https://github.com/KarinistakenXD/Hitsound-Utilities",
  releases: "https://github.com/KarinistakenXD/Hitsound-Utilities/releases",
  osu_profile: "https://osu.ppy.sh/users/28330584",
  magic_copy: "https://github.com/dudehacker/Magic-Copy",
  hitsound_detective: "https://github.com/dudehacker/Hitsound-Detective",
  mapping_tools: "https://github.com/OliBomby/Mapping_Tools",
  mapset_verifier: "https://github.com/Naxesss/MapsetVerifier",
} as const;

export type ProjectLink = keyof typeof projectLinks;

export const latestRelease = () => call<ReleaseCheck>("latest_release");

export async function openProjectLink(link: ProjectLink) {
  if (inTauri) return invoke<void>("open_project_link", { link });
  window.open(projectLinks[link], "_blank", "noopener,noreferrer");
}

export const openMapperProfile = (username: string) => invoke<void>("open_mapper_profile", { username });

export async function readMapsetMedia(dir: string, name: string): Promise<ArrayBuffer> {
  if (inTauri) return invoke<ArrayBuffer>("read_mapset_media", { dir, name });
  const res = await fetch("/dev-api/read_mapset_media", { method: "POST", body: JSON.stringify({ dir, name }) });
  if (!res.ok) throw new Error(await res.text());
  return res.arrayBuffer();
}

export async function decodeVorbis(bytes: ArrayBuffer) {
  const pcm = await invoke<ArrayBuffer>("decode_vorbis", bytes);
  const header = new DataView(pcm, 0, 8);
  const sampleRate = header.getUint32(0, true);
  const count = header.getUint32(4, true);
  const frames = (pcm.byteLength - 8) / (4 * count);
  if ((count !== 1 && count !== 2) || !Number.isInteger(frames)) throw new Error("Invalid decoded Vorbis sample.");
  const channels = Array.from({ length: count }, (_, i) => new Float32Array(pcm, 8 + i * frames * 4, frames));
  return { sampleRate, channels };
}

export const trimVorbis = (bytes: ArrayBuffer, cutFrame: number) =>
  invoke<ArrayBuffer>("trim_vorbis", bytes, { headers: { "x-hsu-cut-frame": String(cutFrame) } });

export function writeTrimmedSample(dir: string, file: string, original: ArrayBuffer, trimmed: Uint8Array) {
  const bytes = new Uint8Array(original.byteLength + trimmed.byteLength);
  bytes.set(new Uint8Array(original));
  bytes.set(trimmed, original.byteLength);
  return invoke<void>("write_trimmed_sample", bytes, {
    headers: {
      "x-hsu-dir": encodeURIComponent(dir),
      "x-hsu-file": encodeURIComponent(file),
      "x-hsu-original-length": String(original.byteLength),
    },
  });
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
