import { type Beatmap, Mode, modeOf } from "../core/beatmap";
import { compareHitsounds, missingSampleFiles } from "../core/detective";
import { isHold, isSpinner, sliderSlides } from "../core/hitobjects";
import { type Difficulty, guessSource } from "../core/mapset";
import { storyboardSamples } from "../core/storyboard";
import { type Edge, edgesOf, sampleNames, voiceOf } from "../core/voices";

// The comparator uses this tolerance. Here it only groups findings and looks up display context.
const SNAP_WINDOW_MS = 2;
export const SPARSE_TARGET_PERCENT = 75;

type FindingKind = "reference-only" | "target-only" | "nearby" | "sparse" | "missing-sound"
  | "off-snap-target" | "storyboard" | "storyboard-with-hitobject" | "missing-file";
type Category = "issues" | "review" | "expected";
const CATEGORY: Record<FindingKind, Category> = {
  "reference-only": "issues",
  "target-only": "issues",
  "nearby": "review",
  "sparse": "review",
  "missing-sound": "issues",
  "off-snap-target": "review",
  "storyboard": "expected",
  "storyboard-with-hitobject": "review",
  "missing-file": "issues",
};

interface Finding {
  kind: FindingKind;
  time: number;
  nearbyTime?: number;
  name: string;
  volume?: number;
}

interface Sample {
  name: string;
  volume: number;
}

interface SnapContents {
  hitobjects: { time: number; label: string; column?: number; samples: Sample[] }[];
  storyboard: (Sample & { time: number })[];
}

export interface DetectionRow {
  time: number;
  nearbyTime?: number;
  findings: Finding[];
  reference?: SnapContents;
  target: SnapContents;
}

export interface DetectionReport {
  difficulty: Difficulty;
  canReviewCopy: boolean;
  issues: DetectionRow[];
  review: DetectionRow[];
  expected: DetectionRow[];
}

function canCompare(reference: Difficulty, target: Difficulty) {
  const mode = modeOf(reference.map);
  return reference.file !== target.file && mode !== Mode.Taiko && modeOf(target.map) === mode;
}

export function detectionReference(diffs: Difficulty[], selectedFile?: string) {
  const selected = diffs.find(({ file }) => file === selectedFile);
  if (selected) return selected;
  const candidates = diffs.filter((difficulty) => diffs.some((target) => canCompare(difficulty, target)));
  const named = guessSource(candidates.map(({ map }) => map));
  if (named !== undefined) return candidates[named];
  return candidates.reduce<Difficulty | undefined>((largest, difficulty) =>
    !largest || difficulty.map.hitObjects.length > largest.map.hitObjects.length ? difficulty : largest, undefined);
}

export function hasDetectionTargets(diffs: Difficulty[], reference: Difficulty) {
  return diffs.some((target) => canCompare(reference, target));
}

function atSnap<T extends { time: number }>(items: T[], start: number, end = start): T[] {
  if (!Number.isFinite(start)) return [];
  let low = 0;
  let high = items.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (items[mid]!.time < start - SNAP_WINDOW_MS) low = mid + 1;
    else high = mid;
  }
  const matching: T[] = [];
  for (let i = low; i < items.length && items[i]!.time <= end + SNAP_WINDOW_MS; i++) {
    matching.push(items[i]!);
  }
  return matching;
}

function edgeLabel(edge: Edge) {
  if (edge.sliderEdge === 0) return "Slider head";
  if (edge.sliderEdge !== undefined) return edge.sliderEdge === sliderSlides(edge.object) ? "Slider tail" : "Slider repeat";
  if (isSpinner(edge.object)) return "Spinner end";
  if (isHold(edge.object)) return "Hold head";
  return "Hitobject";
}

function indexMap(map: Beatmap) {
  const mania = modeOf(map) === Mode.Mania;
  const edges = edgesOf(map).filter(({ time }) => Number.isFinite(time)).sort((a, b) => a.time - b.time);
  const storyboard = storyboardSamples(map).filter(({ time }) => Number.isFinite(time)).sort((a, b) => a.time - b.time);
  return {
    edges,
    contents(start: number, end = start): SnapContents {
      return {
        hitobjects: atSnap(edges, start, end).map((edge) => {
          const voice = voiceOf(map, edge);
          const samples = sampleNames(voice);
          if (voice.kind === "sample") samples.shift();
          return {
            time: edge.time,
            column: mania ? edge.column + 1 : undefined,
            label: edgeLabel(edge),
            samples,
          };
        }),
        storyboard: atSnap(storyboard, start, end).map(({ time, file, volume }) => ({ time, name: file, volume })),
      };
    },
  };
}

function groupFindings(findings: Finding[]) {
  const groups: Record<Category, Finding[][]> = { issues: [], review: [], expected: [] };
  for (const finding of findings.sort((a, b) => a.time - b.time)) {
    const rows = groups[CATEGORY[finding.kind]];
    const row = rows.at(-1);
    const first = row?.[0];
    if (row && first && finding.time - first.time <= SNAP_WINDOW_MS && finding.nearbyTime === first.nearbyTime) {
      row.push(finding);
    } else {
      rows.push([finding]);
    }
  }
  return groups;
}

export function detectionResults(diffs: Difficulty[], files: string[], reference?: Difficulty): DetectionReport[] {
  const referenceIndex = reference && indexMap(reference.map);
  return diffs.flatMap((difficulty) => {
    const { map } = difficulty;
    const findings: Finding[] = missingSampleFiles(map, files, { includeSubfolders: false }).map(({ time, file }) => (
      { kind: "missing-file", name: file, time }
    ));
    const compare = reference && canCompare(reference, difficulty);
    if (!compare && !findings.length) return [];
    const targetIndex = indexMap(map);
    let canReviewCopy = false;
    if (compare && referenceIndex) {
      const { referenceOnly, targetOnly, storyboarded } = compareHitsounds(reference.map, map);
      const lowerRated = difficulty.stars === undefined || reference.stars === undefined || difficulty.stars < reference.stars;
      const sparse = lowerRated && map.hitObjects.length * 100 <= reference.map.hitObjects.length * SPARSE_TARGET_PERCENT;
      for (const { hasTargetEdge, nearbyNoteTime, ...sound } of referenceOnly) {
        let kind: FindingKind = "missing-sound";
        if (hasTargetEdge) kind = "reference-only";
        else if (nearbyNoteTime !== undefined) kind = "nearby";
        else if (sparse) kind = "sparse";
        findings.push({ ...sound, kind, nearbyTime: nearbyNoteTime });
      }
      for (const sound of targetOnly) {
        const sharedSnap = atSnap(referenceIndex.edges, sound.time).length > 0 && atSnap(targetIndex.edges, sound.time).length > 0;
        findings.push({ ...sound, kind: sharedSnap ? "target-only" : "off-snap-target" });
      }
      for (const { time, name, volume, targetNoteCount } of storyboarded) {
        findings.push({ time, name, volume, kind: targetNoteCount ? "storyboard-with-hitobject" : "storyboard" });
      }
      canReviewCopy = targetOnly.length > 0 || referenceOnly.some(({ hasTargetEdge }) => hasTargetEdge);
    }
    if (!findings.length) return [];

    const { issues, review, expected } = groupFindings(findings);
    const rows = (groups: Finding[][]): DetectionRow[] => groups.map((findings) => {
      const { time, nearbyTime } = findings[0]!;
      const end = findings.at(-1)!.time;
      return {
        time,
        nearbyTime,
        findings,
        reference: compare ? referenceIndex?.contents(time, end) : undefined,
        target: nearbyTime === undefined ? targetIndex.contents(time, end) : targetIndex.contents(nearbyTime),
      };
    });
    return [{ difficulty, canReviewCopy, issues: rows(issues), review: rows(review), expected: rows(expected) }];
  });
}
