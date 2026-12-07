// File operations for the UI, implemented by the Rust side (src-tauri).
// In a plain browser (`npm run dev` without Tauri) the same calls go to a small dev
// server in vite.config.ts, so the UI can be worked on and tested in any browser.
import { Channel, invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import type { Mode } from "../core/beatmap";
import { type Pcm, pcmFromTransfer, pcmToTransfer } from "../core/sample-pcm";

export interface MapsetFolder {
  name: string;
  path: string;
  saved: number;
  headers?: string[];
  images?: string[];
  osuNames?: string[];
  /** Edit externally folders only: every file's bytes. */
  bytes?: number;
}

export interface MapsetFiles {
  files: string[];
  osu: { name: string; text: string }[];
  /** Storyboard scripts; absent from lazer mapsets and older preview servers. */
  osb?: { name: string; text: string }[];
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

/** Restores and focuses the app window, for when it follows something the mapper just did elsewhere. */
export async function bringWindowToFront() {
  if (!inTauri) return;
  const window = getCurrentWindow();
  await window.unminimize();
  await window.setFocus();
}

export type UpdateProgress =
  | { step: "downloading"; downloaded: number; total: number | null }
  | { step: "installing" };

/** Downloads, installs and restarts into the signed update. Resolves only if the restart did not happen. */
export function installUpdate(onProgress: (progress: UpdateProgress) => void) {
  const progress = new Channel<UpdateProgress>();
  progress.onmessage = onProgress;
  return invoke<void>("install_update", { progress });
}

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

/** Decodes an Ogg Vorbis sample; Sample delay keeps the default 30 second limit. */
export async function decodeVorbis(bytes: ArrayBuffer, maxSeconds?: number) {
  const options = maxSeconds ? { headers: { "x-hsu-max-seconds": String(maxSeconds) } } : undefined;
  return pcmFromTransfer(await invoke<ArrayBuffer>("decode_vorbis", bytes, options));
}

export const encodeVorbis = (pcm: Pcm, kbps: number) =>
  invoke<ArrayBuffer>("encode_vorbis", pcmToTransfer(pcm), { headers: { "x-hsu-bitrate": String(kbps * 1000) } });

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

/** Writes `converted` as `output` beside `file`, which must still hold `original`. */
export function writeConvertedSample(dir: string, file: string, output: string, original: ArrayBuffer, converted: Uint8Array) {
  const bytes = new Uint8Array(original.byteLength + converted.byteLength);
  bytes.set(new Uint8Array(original));
  bytes.set(converted, original.byteLength);
  return invoke<void>("write_converted_sample", bytes, {
    headers: {
      "x-hsu-dir": encodeURIComponent(dir),
      "x-hsu-file": encodeURIComponent(file),
      "x-hsu-output": encodeURIComponent(output),
      "x-hsu-original-length": String(original.byteLength),
    },
  });
}

/** Sets open in lazer's File → Edit externally, newest first. */
export const lazerEditFolders = () => call<MapsetFolder[]>("lazer_edit_folders");

/** The mapset folder's total size, subfolders included. */
export const mapsetSize = (dir: string) => call<number>("mapset_size", { dir });

/** Deletes an unused sample, if it still holds `original`. */
export const deleteUnusedSample = (dir: string, file: string, original: ArrayBuffer) =>
  invoke<void>("delete_unused_sample", new Uint8Array(original), {
    headers: { "x-hsu-dir": encodeURIComponent(dir), "x-hsu-file": encodeURIComponent(file) },
  });

/** Deletes `file` once `replacement` exists, if it still holds `original`. */
export const removeReplacedSample = (dir: string, file: string, replacement: string, original: ArrayBuffer) =>
  invoke<void>("remove_replaced_sample", new Uint8Array(original), {
    headers: {
      "x-hsu-dir": encodeURIComponent(dir),
      "x-hsu-file": encodeURIComponent(file),
      "x-hsu-replacement": encodeURIComponent(replacement),
    },
  });

export async function revealMapsetFile(dir: string, name?: string) {
  if (!inTauri) throw new Error("Opening the mapset folder is available in the desktop app.");
  await invoke("reveal_mapset_file", { dir, name: name ?? null });
}

export const writeDifficulties = (dir: string, files: DifficultyWrite[]) =>
  call<void>("write_difficulties", { dir, files, stamp: new Date().toISOString().replace(/[:.]/g, "-") });

export async function pickFolder(title: string): Promise<string | null> {
  if (!inTauri) return window.prompt(title);
  const picked = await open({ directory: true, title });
  return typeof picked === "string" ? picked : null;
}

