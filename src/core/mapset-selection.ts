export const MAPSET_REFRESH_MS = 15000;

export interface MapsetSelection {
  path: string;
  saved: number | null;
  revision: number;
}

export type RefreshReason = "scan" | "manual" | "written";

export function pathKey(path: string) {
  const normalized = path.replaceAll("\\", "/").replace(/\/+$/, "");
  return /^[a-z]:(?:\/|$)|^\/\//i.test(normalized) ? normalized.toLowerCase() : normalized;
}

export function isMapsetInSongs(path: string, songs: string | null) {
  if (!songs) return false;
  const folder = pathKey(path);
  const library = pathKey(songs);
  return folder === library || folder.startsWith(`${library}/`);
}

export function findEditorMapset<T extends { osuNames?: string[] }>(mapsets: T[], file: string | null): T | null {
  if (!file) return null;
  const filename = file.toLowerCase();
  const matches = mapsets.filter(({ osuNames }) => osuNames?.some((name) => name.toLowerCase() === filename));
  return matches.length === 1 ? matches[0] ?? null : null;
}

export function selectRecentMapset(
  current: MapsetSelection | null,
  recent: { path: string; saved: number }[],
  reason: RefreshReason,
): MapsetSelection | null {
  const match = current ? recent.find(({ path }) => path === current.path) : recent[0];
  if (!current) {
    return match ? { path: match.path, saved: match.saved, revision: 0 } : null;
  }
  const saved = match?.saved ?? current.saved;
  const reload = reason === "manual" || (reason !== "written" && saved !== current.saved);
  return reload || saved !== current.saved ? { ...current, saved, revision: current.revision + Number(reload) } : current;
}

/**
 * Whether a folder is lazer's File → Edit externally copy: a folder in the temp directory named
 * by the set's 64-character hash. Lazer imports it and removes it on Finish editing.
 */
export function isLazerEditFolder(path: string) {
  const name = path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
  return /^[0-9a-f]{64}$/i.test(name);
}
