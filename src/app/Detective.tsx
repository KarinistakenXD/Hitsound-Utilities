import { Accordion, Anchor, Badge, Button, Group, Paper, Stack, Table, Text } from "@mantine/core";
import { useMemo, useState } from "react";
import { versionOf } from "../core/beatmap";
import type { Difficulty } from "../core/mapset";
import { checksSampleDelay } from "../core/skin-sounds";
import type { CopySelection } from "./Copier";
import { detectionReference, detectionResults, type DetectionRow, hasDetectionTargets, SPARSE_TARGET_PERCENT } from "./detection-results";
import { DifficultyLabel, DifficultyPicker, ModeIcon } from "./DifficultyLabel";
import { timestamp } from "./format";
import { SampleDelay, type ResolveSampleDelays } from "./SampleDelay";
import "./detection.css";

const FINDING_LABEL: Record<DetectionRow["findings"][number]["kind"], string> = {
  "reference-only": "Missing at a target hitobject",
  "target-only": "Extra on a shared snap",
  "missing-sound": "Missing sound and target hitobject",
  "missing-file": "Missing sample file",
  "nearby": "Target hitobject on a nearby snap",
  "sparse": "No hitobject in sparser target",
  "off-snap-target": "Extra target sound without a shared snap",
  "storyboard": "Plays in target storyboard",
  "storyboard-with-hitobject": "Storyboard sound at a target hitobject",
};

const PAGE_SIZE = 12;

export function Detective({ dir, active, loaded: { diffs, files }, busy, onOpenEditor, onResolve, initialReference, readMedia, onResolveDelay }: {
  dir?: string;
  active: boolean;
  loaded: { diffs: Difficulty[]; files: string[] };
  busy: boolean;
  onOpenEditor?: () => void;
  onResolve?: (selection: CopySelection) => void;
  initialReference?: string;
  readMedia?: (name: string) => Promise<ArrayBuffer>;
  onResolveDelay?: ResolveSampleDelays;
}) {
  const [referenceFile, setReferenceFile] = useState(initialReference ?? "");
  const reference = useMemo(() => detectionReference(diffs, referenceFile), [diffs, referenceFile]);
  const results = useMemo(() => active ? detectionResults(diffs, files, reference) : [], [active, diffs, files, reference]);
  const canCompare = reference && hasDetectionTargets(diffs, reference);
  const issueCount = results.reduce((count, report) => count + report.issues.length, 0);
  const reviewCount = results.reduce((count, report) => count + report.review.length, 0);
  const expectedCount = results.reduce((count, report) => count + report.expected.length, 0);

  // Ratings can update the difficulty rows without changing the inputs to the audio scan.
  const musicNames = diffs.map(({ map }) =>
    map.general.get("AudioFilename")?.trim().replaceAll("\\", "/").replace(/^(?:\.\/)+/, "").toLowerCase() ?? "").join("\0");
  const samples = useMemo(() => {
    const music = new Set(musicNames.split("\0"));
    return files.filter((file) => /\.(wav|ogg)$/i.test(file) && !music.has(file.toLowerCase()) && checksSampleDelay(file));
  }, [files, musicNames]);

  return (
    <Stack gap="sm">
      <SampleDelay dir={dir} files={samples} active={active} busy={busy} readMedia={readMedia} onResolve={onResolveDelay} />
      <Group align="end" gap="sm">
        <DifficultyPicker diffs={diffs} value={reference?.file} disabled={busy} onChange={setReferenceFile} />
        {reference && <Text size="xs" c="dimmed" pb={6}>{difficultyStats(reference)}</Text>}
      </Group>
      <Group gap="xs" justify="space-between">
        <Text component="h2" m={0} size="sm" fw={600} className="workbench-section-title">Hitsound differences</Text>
        <Group gap={5}>
          <Badge size="sm" variant="light" color={issueCount ? "red" : "gray"}>{issueCount} issue {issueCount === 1 ? "snap" : "snaps"}</Badge>
          <Badge size="sm" variant="light" color={reviewCount ? "yellow" : "gray"}>{reviewCount} to review</Badge>
          <Badge size="sm" variant="light" color="gray">{expectedCount} expected</Badge>
        </Group>
      </Group>
      {!canCompare && <Text size="sm" c="dimmed">Choose a reference with another supported difficulty in the same mode to compare hitsounds.</Text>}
      {!results.length && <Text size="sm" c="dimmed">{canCompare ? "No hitsound differences found." : "No missing sample files found."}</Text>}
      {onOpenEditor && results.length > 0 && <Text size="xs" c="dimmed">Timeline links jump within the difficulty open in the osu! editor.</Text>}
      {reviewCount > 0 && <Text size="xs" c="dimmed">
        Nearby means within a quarter beat. Sparse-target warnings use a {100 - SPARSE_TARGET_PERCENT}% drop in hitobjects and a lower star rating where available.
      </Text>}
      {results.map(({ difficulty, canReviewCopy, issues, review, expected }) => {
        const name = versionOf(difficulty.map) || difficulty.file;
        const isReference = difficulty.file === reference?.file;
        return (
          <Paper key={`${reference?.file ?? ""}\0${difficulty.file}`} component="section" className="workbench-panel detection-report" withBorder>
            <Stack gap={8}>
              <Group justify="space-between" gap="xs">
                <Group gap={7} wrap="nowrap">
                  <ModeIcon difficulty={difficulty} />
                  <div>
                    <DifficultyLabel difficulty={difficulty} strong />
                    <Text size="xs" c="dimmed">{isReference ? "Reference · " : ""}{difficultyStats(difficulty)}</Text>
                  </div>
                </Group>
                {onResolve && canReviewCopy && reference && (
                  <Button size="compact-xs" variant="light" disabled={busy} onClick={() =>
                    onResolve({ source: reference.file, target: difficulty.file })}>Review copy</Button>
                )}
              </Group>
              {issues.length > 0 && <FindingList rows={issues} label={`${name} issues`} onOpenEditor={onOpenEditor} />}
              {(review.length > 0 || expected.length > 0) && (
                <Accordion variant="contained" multiple className="detection-disclosure">
                  {review.length > 0 && (
                    <Accordion.Item value="review">
                      <Accordion.Control>Review warnings ({review.length})</Accordion.Control>
                      <Accordion.Panel><FindingList rows={review} label={`${name} review warnings`} onOpenEditor={onOpenEditor} /></Accordion.Panel>
                    </Accordion.Item>
                  )}
                  {expected.length > 0 && (
                    <Accordion.Item value="expected">
                      <Accordion.Control>Storyboard and expected differences ({expected.length})</Accordion.Control>
                      <Accordion.Panel><FindingList rows={expected} label={`${name} storyboard and expected differences`} onOpenEditor={onOpenEditor} /></Accordion.Panel>
                    </Accordion.Item>
                  )}
                </Accordion>
              )}
            </Stack>
          </Paper>
        );
      })}
    </Stack>
  );
}

function difficultyStats(difficulty: Difficulty) {
  const count = difficulty.map.hitObjects.length;
  const hitobjects = `${count} ${count === 1 ? "hitobject" : "hitobjects"}`;
  return difficulty.stars === undefined ? hitobjects : `${difficulty.stars.toFixed(2)}★ · ${hitobjects}`;
}

function TimelineLink({ time, onOpenEditor }: { time: number; onOpenEditor?: () => void }) {
  if (!Number.isFinite(time)) return <Text size="xs" c="dimmed">Unknown</Text>;
  const label = timestamp(time);
  return onOpenEditor
    ? <Anchor size="xs" href={`osu://edit/${label}`} onClick={onOpenEditor}>{label}</Anchor>
    : <Text size="xs">{label}</Text>;
}

function SnapDetails({ contents, time }: { contents: DetectionRow["reference"]; time: number }) {
  if (!contents) return <Text size="xs" c="dimmed">—</Text>;
  return (
    <div className="detection-snap">
      {!contents.hitobjects.length && <Text size="xs" c="dimmed">No hitobject</Text>}
      {contents.hitobjects.map(({ label, column, samples, time: edgeTime }, index) => (
        <div key={index}>
          <Text size="xs" c="dimmed">
            {column === undefined ? label : `Column ${column}${label === "Hitobject" ? "" : ` · ${label}`}`}
            {timestamp(edgeTime) !== timestamp(time) && ` · ${timestamp(edgeTime)}`}
          </Text>
          <Text size="xs">{samples.length ? samples.map(({ name, volume }) => `${name} · ${volume}%`).join(", ") : "No compared sample"}</Text>
        </div>
      ))}
      {contents.storyboard.map(({ name, time: sampleTime, volume }, index) => (
        <div key={index}>
          <Text size="xs" c="dimmed">Storyboard{timestamp(sampleTime) !== timestamp(time) && ` · ${timestamp(sampleTime)}`}</Text>
          <Text size="xs">{name} · {volume}%</Text>
        </div>
      ))}
    </div>
  );
}

function FindingList({ rows, label, onOpenEditor }: {
  rows: DetectionRow[];
  label: string;
  onOpenEditor?: () => void;
}) {
  const [limit, setLimit] = useState(PAGE_SIZE);
  return (
    <Stack gap={4}>
      <Table.ScrollContainer minWidth={580} type="native">
        <Table aria-label={label} verticalSpacing={5} horizontalSpacing={7} className="detection-table">
          <Table.Thead>
            <Table.Tr>
              <Table.Th w={105} scope="col">Timeline</Table.Th>
              <Table.Th w="25%" scope="col">Reference</Table.Th>
              <Table.Th w="25%" scope="col">Target</Table.Th>
              <Table.Th scope="col">Difference</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.slice(0, limit).map(({ time, nearbyTime, findings, reference, target }, index) => (
              <Table.Tr key={index}>
                <Table.Td>
                  <TimelineLink time={time} onOpenEditor={onOpenEditor} />
                  {nearbyTime !== undefined && (
                    <div>
                      <Text size="xs" c="dimmed">Target {nearbyTime > time ? "+" : "−"}{Number(Math.abs(nearbyTime - time).toFixed(2))} ms</Text>
                      <TimelineLink time={nearbyTime} onOpenEditor={onOpenEditor} />
                    </div>
                  )}
                </Table.Td>
                <Table.Td><SnapDetails contents={reference} time={time} /></Table.Td>
                <Table.Td><SnapDetails contents={target} time={time} /></Table.Td>
                <Table.Td>
                  <div className="detection-snap">
                    {findings.map(({ kind, name, volume, time: findingTime }, index) => (
                      <div key={index}>
                        <Text size="xs" fw={600}>{FINDING_LABEL[kind]}</Text>
                        <Text size="xs" c="dimmed">
                          {name}{volume !== undefined && ` · ${volume}%`}
                          {Number.isFinite(findingTime) && timestamp(findingTime) !== timestamp(time) && ` · ${timestamp(findingTime)}`}
                        </Text>
                      </div>
                    ))}
                  </div>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      {rows.length > limit && (
        <Button size="compact-xs" variant="subtle" w="fit-content" onClick={() => setLimit((value) => value + PAGE_SIZE)}>
          Show more ({rows.length - limit} remaining)
        </Button>
      )}
    </Stack>
  );
}
