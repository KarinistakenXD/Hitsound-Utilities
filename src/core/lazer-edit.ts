import { parseBeatmap } from "./beatmap";

/** A folder lazer's File → Edit externally made, with the headers of its difficulties. */
export interface LazerEditFolder {
  path: string;
  saved: number;
  headers?: string[];
}

/** What lazer's live feed last reported. `id` is 0 or negative for a local, unsubmitted difficulty. */
export interface LazerBeatmapReport {
  id: number;
  setId: number | null;
  /** "Artist - Title [Difficulty]", with the Unicode metadata where it is set. */
  name: string;
}

function positiveId(value: string | undefined) {
  const id = Number(value?.trim());
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

function nonblank(value: string | undefined) {
  return value?.trim() ?? "";
}

function difficulties(folder: LazerEditFolder) {
  return (folder.headers ?? []).map((header) => {
    const { metadata } = parseBeatmap(header.split(/\r?\n\[(?:TimingPoints|HitObjects)\]/i, 1)[0]!);
    const title = nonblank(metadata.get("TitleUnicode")) || nonblank(metadata.get("Title"));
    const artist = nonblank(metadata.get("ArtistUnicode")) || nonblank(metadata.get("Artist"));
    const version = nonblank(metadata.get("Version"));
    const song = artist ? `${artist} - ${title}` : title;
    return {
      beatmapId: positiveId(metadata.get("BeatmapID")),
      setId: positiveId(metadata.get("BeatmapSetID")),
      name: version ? `${song} [${version}]` : song,
    };
  });
}

/**
 * The Edit externally folder lazer is working on now, or null.
 *
 * With lazer's live feed, the folder holding the reported difficulty: by its submitted ID, then its
 * submitted set, then its "Artist - Title [Difficulty]" for a local map. Lazer keeps reporting the
 * editor's beatmap while the set is mounted, because its Edit externally screen sets no activity.
 * Without a match, the newest folder that appeared while the app was watching (`fresh`): a folder
 * already there at startup may be left over from a session lazer closed without Finish.
 * `folders` is newest first.
 */
export function findLazerEdit<T extends LazerEditFolder>(
  folders: readonly T[],
  beatmap: LazerBeatmapReport | null,
  fresh: ReadonlySet<string>,
): T | null {
  if (beatmap) {
    const all = folders.map((folder) => ({ folder, maps: difficulties(folder) }));
    const match = (beatmap.id > 0 ? all.find(({ maps }) => maps.some((map) => map.beatmapId === beatmap.id)) : undefined)
      ?? (beatmap.setId ? all.find(({ maps }) => maps.some((map) => map.setId === beatmap.setId)) : undefined)
      ?? all.find(({ maps }) => maps.some((map) => map.name === beatmap.name));
    if (match) return match.folder;
  }
  return folders.find(({ path }) => fresh.has(path)) ?? null;
}

/** What the app remembers between looks at the temp folder. */
export interface LazerEditWatch {
  /** Folders there at the first look, until each is gone. Null before the first look. */
  startup: Set<string> | null;
  /** Each folder's newest save and size at the last look. */
  last: Map<string, string>;
  /** Folders shown so far: they stay shown while they exist. */
  shown: Set<string>;
}

export const newLazerEditWatch = (): LazerEditWatch => ({ startup: null, last: new Map(), shown: new Set() });

/**
 * Takes one look's folders (newest first) and returns the ones to show and which of them are fresh.
 * Lazer copies the set in file by file, so a folder is shown once two looks in a row find the same
 * newest save and size. After that it stays shown while it exists, so the app's own writes into it
 * don't hide it. Fresh folders appeared after the first look; a startup folder counts as fresh again
 * once it was removed, because mounting the same set again reuses its path.
 */
export function watchLazerEdits<T extends LazerEditFolder & { bytes?: number }>(
  watch: LazerEditWatch,
  folders: readonly T[],
): { folders: T[]; fresh: Set<string> } {
  const present = new Set(folders.map(({ path }) => path));
  watch.startup ??= new Set(present);
  for (const path of watch.startup) if (!present.has(path)) watch.startup.delete(path);
  for (const path of watch.shown) if (!present.has(path)) watch.shown.delete(path);
  const last = watch.last;
  watch.last = new Map(folders.map(({ path, saved, bytes }) => [path, `${saved}:${bytes ?? ""}`]));
  for (const [path, key] of watch.last) if (last.get(path) === key) watch.shown.add(path);
  const shown = folders.filter(({ path }) => watch.shown.has(path));
  return { folders: shown, fresh: new Set(shown.map(({ path }) => path).filter((path) => !watch.startup!.has(path))) };
}
