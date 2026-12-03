import type { Beatmap } from "./beatmap";
import { getHitSample } from "./hitobjects";
import { storyboardSamples } from "./storyboard";
import { edgesOf, soundOccurrences } from "./voices";

const MATCH_WINDOW_MS = 2;
type Occurrence = ReturnType<typeof soundOccurrences>[number];
type Sound = Omit<Occurrence, "storyboard">;
const byTime = (a: { time: number }, b: { time: number }) => a.time - b.time;
const samplePath = (name: string) => name.replaceAll("\\", "/").replace(/^(\.\/)+/, "").toLowerCase();
const soundInfo = ({ time, name, volume }: Occurrence): Sound => ({ time, name, volume });

function soundsByNameAndVolume(map: Beatmap) {
  const groups = new Map<string, Occurrence[]>();
  for (const sound of soundOccurrences(map, { includeHitnormals: false })) {
    if (!Number.isFinite(sound.time)) continue;
    const name = samplePath(sound.name);
    const key = `${name}@${sound.volume}`;
    const event = { ...sound, name };
    const group = groups.get(key);
    if (group) group.push(event);
    else groups.set(key, [event]);
  }
  return groups;
}

// Match sorted occurrences one to one so one sound cannot account for a whole chord.
function matchSounds(reference: Occurrence[], target: Occurrence[], onMatch?: (sound: Occurrence) => void) {
  const referenceOnly: Occurrence[] = [];
  const targetOnly: Occurrence[] = [];
  let i = 0;
  for (const sound of reference) {
    while (i < target.length && target[i]!.time < sound.time - MATCH_WINDOW_MS) targetOnly.push(target[i++]!);
    const match = target[i];
    if (match && match.time <= sound.time + MATCH_WINDOW_MS) {
      onMatch?.(match);
      i++;
    } else {
      referenceOnly.push(sound);
    }
  }
  for (; i < target.length; i++) targetOnly.push(target[i]!);
  return { referenceOnly, targetOnly };
}

export function compareHitsounds(reference: Beatmap, target: Beatmap) {
  const referenceGroups = soundsByNameAndVolume(reference);
  const targetGroups = soundsByNameAndVolume(target);
  const unmatched: Sound[] = [];
  const targetOnly: Sound[] = [];
  const storyboardMatches: Sound[] = [];
  for (const [key, referenceSounds] of referenceGroups) {
    const targetSounds = targetGroups.get(key) ?? [];
    targetGroups.delete(key);
    const drift = matchSounds(referenceSounds, targetSounds);
    for (const sound of drift.referenceOnly) unmatched.push(soundInfo(sound));
    for (const sound of drift.targetOnly) targetOnly.push(soundInfo(sound));

    const targetStoryboard = targetSounds.filter((sound) => sound.storyboard);
    if (!targetStoryboard.length) continue;
    // For placement, reserve matching notes and existing storyboard events before
    // reporting a note-to-storyboard match. Drift still considers all sounds together.
    const notes = matchSounds(
      referenceSounds.filter((sound) => !sound.storyboard),
      targetSounds.filter((sound) => !sound.storyboard),
    );
    if (notes.referenceOnly.length) {
      const storyboard = matchSounds(referenceSounds.filter((sound) => sound.storyboard), targetStoryboard);
      matchSounds(notes.referenceOnly, storyboard.targetOnly, (sound) => storyboardMatches.push(soundInfo(sound)));
    }
  }
  for (const group of targetGroups.values()) {
    for (const sound of group) targetOnly.push(soundInfo(sound));
  }

  const targetEdges = edgesOf(target).filter((edge) => Number.isFinite(edge.time)).sort(byTime);
  function withNoteCounts(sounds: Sound[]) {
    let first = 0;
    let end = 0;
    return sounds.sort(byTime).map((sound) => {
      while (first < targetEdges.length && targetEdges[first]!.time < sound.time - MATCH_WINDOW_MS) first++;
      end = Math.max(first, end);
      while (end < targetEdges.length && targetEdges[end]!.time <= sound.time + MATCH_WINDOW_MS) end++;
      return { ...sound, targetNoteCount: end - first };
    });
  }
  const referenceOnly = withNoteCounts(unmatched).map(({ targetNoteCount, ...sound }) => ({
    ...sound,
    hasTargetEdge: targetNoteCount > 0,
  }));
  return { referenceOnly, targetOnly: targetOnly.sort(byTime), storyboarded: withNoteCounts(storyboardMatches) };
}

export function driftGroups(
  reference: Beatmap,
  target: Beatmap,
): { kind: "no-note" | "storyboard" | "mismatch"; label: string; sounds: (Sound & { targetNoteCount?: number })[] }[] {
  const { referenceOnly, targetOnly, storyboarded } = compareHitsounds(reference, target);
  return [
    { kind: "no-note", label: "No target note · sound in storyboard", sounds: storyboarded.filter((sound) => !sound.targetNoteCount) },
    { kind: "storyboard", label: "Target notes present · sound in storyboard", sounds: storyboarded.filter((sound) => sound.targetNoteCount > 0) },
    { kind: "mismatch", label: "Sound missing · target notes present", sounds: referenceOnly.filter((sound) => sound.hasTargetEdge) },
    { kind: "no-note", label: "Sound missing · no target note", sounds: referenceOnly.filter((sound) => !sound.hasTargetEdge) },
    { kind: "mismatch", label: "Target-only sounds", sounds: targetOnly },
  ];
}

export function missingSampleFiles(map: Beatmap, files: string[], { includeSubfolders = true } = {}) {
  const seen = new Set(files.map(samplePath));
  const references = [
    ...map.hitObjects.map((object) => ({ time: object.time, file: getHitSample(object)[4] })),
    ...storyboardSamples(map).map(({ time, file }) => ({ time, file })),
  ];
  return references.sort(byTime).filter(({ file }) => {
    const path = samplePath(file);
    if (!path || seen.has(path) || (!includeSubfolders && path.includes("/"))) return false;
    seen.add(path);
    return true;
  });
}
