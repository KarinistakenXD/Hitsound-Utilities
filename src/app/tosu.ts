import { pathKey } from "../core/mapset-selection";
import type { MapsetFeed } from "./mapset-feed";

const MAP_STATES = new Set([0, 1, 2, 4, 5]); // Menu, editor, play, edit and play selection.

// Undefined means the frame has no new selection. Null means the source left this library.
export function tosuMapset(message: string, songs: string): string | null | undefined {
  let data;
  try {
    data = JSON.parse(message);
  } catch {
    return undefined;
  }
  if (data?.client === "lazer" || data?.state?.number === 3) return null;
  if (typeof data?.folders?.songs !== "string" || !data.folders.songs) return undefined;
  if (pathKey(data.folders.songs) !== pathKey(songs)) return null;
  if (!MAP_STATES.has(data?.state?.number)) return undefined;
  const name = data.folders.beatmap || data.directPath?.beatmapFolder;
  if (typeof name !== "string" || !name.trim() || name === "." || name === ".." || /[/\\:\0]/.test(name)) return undefined;
  return name;
}

export const tosuFeed: MapsetFeed = {
  url: "ws://127.0.0.1:24050/websocket/v2",
  subscribe: 'applyFilters:["client","state","folders","directPath"]',
  parse: (songs) => (message) => tosuMapset(message, songs),
};
