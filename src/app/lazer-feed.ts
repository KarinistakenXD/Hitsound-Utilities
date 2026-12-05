import { useEffect, useState } from "react";

const SOCKET_URL = "ws://127.0.0.1:49727/";
const RECONNECT_MS = 10_000;

type LazerActivity = "Song select" | "Editing" | "Playing";

interface LazerFeedState {
  activity: LazerActivity | null;
  beatmap: { id: number; setId: number | null; name: string } | null;
}

const EMPTY: LazerFeedState = { activity: null, beatmap: null };

function activityLabel(status: string): LazerActivity | null {
  switch (status) {
    case "ChoosingBeatmap":
      return "Song select";
    case "EditingBeatmap":
    case "ModdingBeatmap":
      return "Editing";
    case "InSoloGame":
    case "InMultiplayerGame":
    case "InPlaylistGame":
    case "PlayingDailyChallenge":
    case "TestingBeatmap":
      return "Playing";
    default:
      return null;
  }
}

function nonblankText(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export function readLazerMessage(message: string, previous: LazerFeedState = EMPTY): LazerFeedState {
  let frame;
  try {
    frame = JSON.parse(message);
  } catch {
    return previous;
  }

  if (frame?.type === "UserActivityWebSocketMessage" && typeof frame.status === "string") {
    const activity = activityLabel(frame.status);
    return previous.activity === activity ? previous : { ...previous, activity };
  }

  if (frame?.type !== "BeatmapStateWebSocketMessage") return previous;
  const beatmap = frame.beatmap;
  const id = beatmap?.beatmap_id;
  const submittedSet = beatmap?.beatmapset_id;
  const title = nonblankText(beatmap?.metadata?.title_unicode) || nonblankText(beatmap?.metadata?.title);
  if (typeof id !== "number" || !Number.isSafeInteger(id) || !title) return previous;
  const setId = typeof submittedSet === "number" && Number.isSafeInteger(submittedSet) && submittedSet > 0
    ? submittedSet : null;

  const artist = nonblankText(beatmap.metadata?.artist_unicode) || nonblankText(beatmap.metadata?.artist);
  const difficulty = nonblankText(beatmap.difficulty_name);
  const song = artist ? `${artist} - ${title}` : title;
  const name = difficulty ? `${song} [${difficulty}]` : song;
  if (previous.beatmap?.id === id && previous.beatmap.setId === setId && previous.beatmap.name === name) return previous;
  return { ...previous, beatmap: { id, setId, name } };
}

export function useLazerFeed(enabled: boolean) {
  const [live, setLive] = useState<LazerFeedState | null>(null);

  useEffect(() => {
    setLive(null);
    if (!enabled) return;
    let disposed = false;
    let socket: WebSocket | undefined;
    let timer = window.setTimeout(connect, 0);

    function connect() {
      socket = new WebSocket(SOCKET_URL);
      socket.onopen = () => { if (!disposed) setLive(EMPTY); };
      socket.onmessage = ({ data }) => {
        if (!disposed && typeof data === "string") {
          setLive((previous) => previous && readLazerMessage(data, previous));
        }
      };
      socket.onclose = () => {
        if (disposed) return;
        setLive(null);
        timer = window.setTimeout(connect, RECONNECT_MS);
      };
    }

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      socket?.close();
    };
  }, [enabled]);

  return enabled ? live : null;
}
