export const MAPSET_REFRESH_MS = 30000;

export interface MapsetSelection {
  path: string;
  saved: number | null;
  revision: number;
}

export type RefreshReason = "initial" | "auto" | "manual" | "written";

export function selectRecentMapset(
  current: MapsetSelection | null,
  recent: { path: string; saved: number }[],
  reason: RefreshReason,
): MapsetSelection | null {
  const match = !current || reason === "auto" ? recent[0] : recent.find(({ path }) => path === current.path);
  if (!current || (match && match.path !== current.path)) {
    return match ? { path: match.path, saved: match.saved, revision: 0 } : null;
  }
  const saved = match?.saved ?? current.saved;
  const reload = reason === "manual" || (reason !== "written" && saved !== current.saved);
  return reload || saved !== current.saved ? { ...current, saved, revision: current.revision + Number(reload) } : current;
}
