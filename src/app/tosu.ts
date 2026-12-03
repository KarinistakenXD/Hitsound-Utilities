import { useEffect, useState } from "react";
import { pathKey } from "../core/mapset-selection";

const TOSU_URL = "ws://127.0.0.1:24050/websocket/v2";
const RECONNECT_MS = 10_000;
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

export function useTosuMapset(songs: string | null) {
  const [live, setLive] = useState<{ songs: string; name: string } | null>(null);
  useEffect(() => {
    if (!songs) return;
    const songsPath = songs;
    let disposed = false;
    let socket: WebSocket | undefined;
    let name: string | null = null;
    let timer = window.setTimeout(connect, 0);

    function connect() {
      socket = new WebSocket(TOSU_URL);
      socket.onopen = () => {
        // Newer tosu versions can omit unrelated gameplay data from the stream.
        socket?.send('applyFilters:["client","state","folders","directPath"]');
      };
      socket.onmessage = ({ data }) => {
        if (disposed || typeof data !== "string") return;
        const next = tosuMapset(data, songsPath);
        if (next === undefined || next === name) return;
        name = next;
        setLive(next === null ? null : { songs: songsPath, name: next });
      };
      socket.onclose = () => {
        if (disposed) return;
        name = null;
        setLive(null);
        timer = window.setTimeout(connect, RECONNECT_MS);
      };
    }

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      socket?.close();
    };
  }, [songs]);
  return live?.songs === songs ? live.name : null;
}
