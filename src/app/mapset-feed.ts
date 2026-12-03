import { useEffect, useState } from "react";

export interface MapsetFeed {
  url: string;
  subscribe: string;
  parse: (songs: string) => (message: string) => string | null | undefined;
}

export function useMapsetFeed(songs: string | null, feed: MapsetFeed) {
  const [live, setLive] = useState<{ songs: string; name: string } | null>(null);
  useEffect(() => {
    setLive(null);
    if (!songs) return;
    const songsPath = songs;
    let disposed = false;
    let socket: WebSocket | undefined;
    let timer = window.setTimeout(connect, 0);

    function connect() {
      const parse = feed.parse(songsPath);
      let name: string | null = null;
      const connection = new WebSocket(feed.url);
      socket = connection;
      connection.onopen = () => connection.send(feed.subscribe);
      connection.onmessage = ({ data }) => {
        if (disposed || typeof data !== "string") return;
        const next = parse(data);
        if (next === undefined || next === name) return;
        name = next;
        setLive(next === null ? null : { songs: songsPath, name: next });
      };
      connection.onclose = () => {
        if (disposed) return;
        setLive(null);
        timer = window.setTimeout(connect, 10_000);
      };
    }

    return () => {
      disposed = true;
      window.clearTimeout(timer);
      socket?.close();
    };
  }, [songs, feed]);
  return live?.songs === songs ? live.name : null;
}
