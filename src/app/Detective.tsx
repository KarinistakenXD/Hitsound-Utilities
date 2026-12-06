import { Accordion, Anchor, Badge, Button, Group, Paper, Stack, Table, Text } from "@mantine/core";
import { useMemo, useState } from "react";
import { versionOf } from "../core/beatmap";
import type { Difficulty } from "../core/mapset";
import { checksSampleDelay } from "../core/skin-sounds";
import type { CopySelection } from "./Copier";
import { detectionReference, detectionResults, type DetectionRow, hasDetectionTargets, SPARSE_TARGET_PERCENT } from "./detection-results";
import { DifficultyLabel, DifficultyPicker, ModeIcon } from "./DifficultyLabel";
import { timestamp } from "./format";
import type { MessageKey } from "./i18n";
import { useLanguage } from "./language";
import { SampleDelay, type ResolveSampleDelays } from "./SampleDelay";
import "./detection.css";

// The detection rows name hitobject edges in English; these are their display keys.
const EDGE_LABEL: Record<string, MessageKey> = {
  "Slider head": "detection.edge.sliderHead",
  "Slider tail": "detection.edge.sliderTail",
  "Slider repeat": "detection.edge.sliderRepeat",
  "Spinner end": "detection.edge.spinnerEnd",
  "Hold head": "detection.edge.holdHead",
  Hitobject: "detection.edge.hitobject",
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
  const { t, tn } = useLanguage();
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
        {reference && <Text size="xs" c="dimmed" pb={6}>{difficultyStats(reference, tn)}</Text>}
      </Group>
      <Group gap="xs" justify="space-between">
        <Text component="h2" m={0} size="sm" fw={600} className="workbench-section-title">{t("detection.title")}</Text>
        <Group gap={5}>
          <Badge size="sm" variant="light" color={issueCount ? "red" : "gray"}>{tn("detection.issues", issueCount)}</Badge>
          <Badge size="sm" variant="light" color={reviewCount ? "yellow" : "gray"}>{t("detection.toReview", { count: reviewCount })}</Badge>
          <Badge size="sm" variant="light" color="gray">{t("detection.expected", { count: expectedCount })}</Badge>
        </Group>
      </Group>
      {!canCompare && <Text size="sm" c="dimmed">{t("detection.chooseReference")}</Text>}
      {!results.length && <Text size="sm" c="dimmed">{canCompare ? t("detection.none") : t("detection.noMissing")}</Text>}
      {onOpenEditor && results.length > 0 && <Text size="xs" c="dimmed">{t("detection.timelineNote")}</Text>}
      {reviewCount > 0 && <Text size="xs" c="dimmed">{t("detection.reviewNote", { percent: 100 - SPARSE_TARGET_PERCENT })}</Text>}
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
                    <Text size="xs" c="dimmed">{isReference ? `${t("detection.reference")} · ` : ""}{difficultyStats(difficulty, tn)}</Text>
                  </div>
                </Group>
                {onResolve && canReviewCopy && reference && (
                  <Button size="compact-xs" variant="light" disabled={busy} onClick={() =>
                    onResolve({ source: reference.file, target: difficulty.file })}>{t("detection.reviewCopy")}</Button>
                )}
              </Group>
              {issues.length > 0 && <FindingList rows={issues} label={t("detection.issuesLabel", { name })} onOpenEditor={onOpenEditor} />}
              {(review.length > 0 || expected.length > 0) && (
                <Accordion variant="contained" multiple className="detection-disclosure">
                  {review.length > 0 && (
                    <Accordion.Item value="review">
                      <Accordion.Control>{t("detection.reviewWarnings", { count: review.length })}</Accordion.Control>
                      <Accordion.Panel><FindingList rows={review} label={t("detection.reviewLabel", { name })} onOpenEditor={onOpenEditor} /></Accordion.Panel>
                    </Accordion.Item>
                  )}
                  {expected.length > 0 && (
                    <Accordion.Item value="expected">
                      <Accordion.Control>{t("detection.expectedDifferences", { count: expected.length })}</Accordion.Control>
                      <Accordion.Panel><FindingList rows={expected} label={t("detection.expectedLabel", { name })} onOpenEditor={onOpenEditor} /></Accordion.Panel>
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

function difficultyStats(difficulty: Difficulty, tn: ReturnType<typeof useLanguage>["tn"]) {
  const hitobjects = tn("detection.hitobjects", difficulty.map.hitObjects.length);
  return difficulty.stars === undefined ? hitobjects : `${difficulty.stars.toFixed(2)}★ · ${hitobjects}`;
}

function TimelineLink({ time, onOpenEditor }: { time: number; onOpenEditor?: () => void }) {
  const { t } = useLanguage();
  if (!Number.isFinite(time)) return <Text size="xs" c="dimmed">{t("detection.unknownTime")}</Text>;
  const label = timestamp(time);
  return onOpenEditor
    ? <Anchor size="xs" href={`osu://edit/${label}`} onClick={onOpenEditor}>{label}</Anchor>
    : <Text size="xs">{label}</Text>;
}

function edgeName(label: string, t: ReturnType<typeof useLanguage>["t"]) {
  const key = EDGE_LABEL[label];
  return key ? t(key) : label;
}

function SnapDetails({ contents, time }: { contents: DetectionRow["reference"]; time: number }) {
  const { t } = useLanguage();
  if (!contents) return <Text size="xs" c="dimmed">—</Text>;
  return (
    <div className="detection-snap">
      {!contents.hitobjects.length && <Text size="xs" c="dimmed">{t("detection.noHitobject")}</Text>}
      {contents.hitobjects.map(({ label, column, samples, time: edgeTime }, index) => (
        <div key={index}>
          <Text size="xs" c="dimmed">
            {column === undefined ? edgeName(label, t)
              : `${t("detection.column", { column })}${label === "Hitobject" ? "" : ` · ${edgeName(label, t)}`}`}
            {timestamp(edgeTime) !== timestamp(time) && ` · ${timestamp(edgeTime)}`}
          </Text>
          <Text size="xs">{samples.length ? samples.map(({ name, volume }) => `${name} · ${volume}%`).join(", ") : t("detection.noSample")}</Text>
        </div>
      ))}
      {contents.storyboard.map(({ name, time: sampleTime, volume }, index) => (
        <div key={index}>
          <Text size="xs" c="dimmed">{t("detection.storyboard")}{timestamp(sampleTime) !== timestamp(time) && ` · ${timestamp(sampleTime)}`}</Text>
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
  const { t } = useLanguage();
  const [limit, setLimit] = useState(PAGE_SIZE);
  return (
    <Stack gap={4}>
      <Table.ScrollContainer minWidth={580} type="native">
        <Table aria-label={label} verticalSpacing={5} horizontalSpacing={7} className="detection-table">
          <Table.Thead>
            <Table.Tr>
              <Table.Th w={105} scope="col">{t("detection.column.timeline")}</Table.Th>
              <Table.Th w="25%" scope="col">{t("detection.reference")}</Table.Th>
              <Table.Th w="25%" scope="col">{t("detection.column.target")}</Table.Th>
              <Table.Th scope="col">{t("detection.column.difference")}</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {rows.slice(0, limit).map(({ time, nearbyTime, findings, reference, target }, index) => (
              <Table.Tr key={index}>
                <Table.Td>
                  <TimelineLink time={time} onOpenEditor={onOpenEditor} />
                  {nearbyTime !== undefined && (
                    <div>
                      <Text size="xs" c="dimmed">{t("detection.targetOffset", { offset: `${nearbyTime > time ? "+" : "−"}${Number(Math.abs(nearbyTime - time).toFixed(2))}` })}</Text>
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
                        <Text size="xs" fw={600}>{t(`detection.finding.${kind}`)}</Text>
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
          {t("detection.showMore", { count: rows.length - limit })}
        </Button>
      )}
    </Stack>
  );
}
