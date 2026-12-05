import { describe, expect, it } from "vitest";
import { readLazerMessage } from "../src/app/lazer-feed";

const activity = (status: string) => JSON.stringify({ type: "UserActivityWebSocketMessage", status });
const beatmap = {
  type: "BeatmapStateWebSocketMessage",
  beatmap: {
    beatmap_id: 10,
    beatmapset_id: 2,
    metadata: { artist: "Artist", title: "Song", title_unicode: "曲" },
    difficulty_name: "Hard",
  },
};

describe("lazer's active beatmap feed", () => {
  it("updates the difficulty without changing the current activity", () => {
    const initial = readLazerMessage(JSON.stringify(beatmap));
    const selected = readLazerMessage(activity("ChoosingBeatmap"), initial);
    expect(selected).toEqual({ activity: "Song select", beatmap: { id: 10, setId: 2, name: "Artist - 曲 [Hard]" } });

    const harder = { ...beatmap, beatmap: { ...beatmap.beatmap, beatmap_id: 11, difficulty_name: "Expert" } };
    expect(readLazerMessage(JSON.stringify(harder), selected)).toEqual({
      activity: "Song select", beatmap: { id: 11, setId: 2, name: "Artist - 曲 [Expert]" },
    });
  });

  it("updates the submitted set ID even when the difficulty label and ID are the same", () => {
    const previous = readLazerMessage(JSON.stringify(beatmap));
    const changed = { ...beatmap, beatmap: { ...beatmap.beatmap, beatmapset_id: 3 } };
    expect(readLazerMessage(JSON.stringify(changed), previous).beatmap?.setId).toBe(3);
  });

  it.each([
    ["EditingBeatmap", "Editing"], ["ModdingBeatmap", "Editing"],
    ["InSoloGame", "Playing"], ["InMultiplayerGame", "Playing"], ["InPlaylistGame", "Playing"],
    ["PlayingDailyChallenge", "Playing"], ["TestingBeatmap", "Playing"],
  ])("labels %s as %s when activity arrives first", (status, label) => {
    const state = readLazerMessage(activity(status));
    expect(state.beatmap).toBeNull();
    expect(readLazerMessage(JSON.stringify(beatmap), state)).toMatchObject({ activity: label, beatmap: { id: 10 } });
  });

  it("keeps the last difficulty available when leaving and returning to the editor", () => {
    const selected = readLazerMessage(JSON.stringify(beatmap), readLazerMessage(activity("EditingBeatmap")));
    const idle = readLazerMessage(activity("Idle"), selected);
    expect(idle.activity).toBeNull();
    expect(readLazerMessage(activity("ModdingBeatmap"), idle)).toEqual(selected);
  });

  it("accepts an unpublished difficulty reported by lazer", () => {
    const local = { ...beatmap, beatmap: { beatmap_id: -1, metadata: { title: "Draft" } } };
    expect(readLazerMessage(JSON.stringify(local)).beatmap).toEqual({ id: -1, setId: null, name: "Draft" });
  });

  it("ignores malformed and duplicate frames", () => {
    const state = readLazerMessage(JSON.stringify(beatmap));
    for (const frame of [
      "not JSON", "null", '{"type":"Unknown"}', '{"type":"UserActivityWebSocketMessage"}',
      '{"type":"BeatmapStateWebSocketMessage","beatmap":{"beatmap_id":"42","metadata":{"title":"Wrong"}}}',
      JSON.stringify(beatmap),
    ]) {
      expect(readLazerMessage(frame, state)).toBe(state);
    }
  });
});
