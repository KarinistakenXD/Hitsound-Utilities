import { pathKey } from "../core/mapset-selection";
import type { MapsetFeed } from "./mapset-feed";

export function streamCompanionMapset(songs: string) {
  let running = false;
  let file: string | null = null;
  const library = pathKey(songs);

  return (message: string): string | null | undefined => {
    let tokens: { osuIsRunning?: unknown; osuFileLocation?: unknown } | null;
    try {
      tokens = JSON.parse(message);
    } catch {
      return undefined;
    }
    if (tokens?.osuIsRunning === 0) {
      running = false;
      file = null;
      return null;
    }
    if (tokens?.osuIsRunning === 1) running = true;

    // The endpoint sends only tokens whose values changed.
    const location = tokens?.osuFileLocation;
    if (typeof location === "string" || location === null) {
      file = location;
    } else if (tokens?.osuIsRunning !== 1) {
      return undefined;
    }
    if (!running) return undefined;
    if (!file) return null;

    const parts = file.replaceAll("\\", "/").split("/");
    const name = parts.pop();
    const folder = parts.pop();
    if (!name?.toLowerCase().endsWith(".osu") || /[:\0]/.test(name)
      || !folder?.trim() || folder === "." || folder === ".." || /[:\0]/.test(folder)
      || pathKey(parts.join("/")) !== library) return null;
    return folder;
  };
}

export const streamCompanionFeed: MapsetFeed = {
  url: "ws://127.0.0.1:20727/tokens",
  subscribe: '["osuIsRunning","osuFileLocation"]',
  parse: streamCompanionMapset,
};
