import {
  Accordion,
  Alert,
  Anchor,
  Badge,
  Button,
  Checkbox,
  Group,
  Paper,
  ScrollArea,
  Stack,
  Switch,
  Table,
  Text,
  Tooltip,
} from "@mantine/core";
import { IconAlertTriangle, IconCheck, IconDeviceFloppy } from "@tabler/icons-react";
import { useMemo, useState } from "react";
import { Mode, modeOf, versionOf } from "../core/beatmap";
import { defaultOptions, type DropReason } from "../core/copier";
import {
  canReceiveHitsounds,
  type CopyResult,
  type Difficulty,
  guessSource,
  planCopy,
} from "../core/mapset";
import { sameBeatGrid } from "../core/timing";
import type { DifficultyWrite } from "./backend";
import { timestamp } from "./format";
import { DifficultyLabel, DifficultyPicker, ModeIcon } from "./DifficultyLabel";
import { useIsland } from "./island-state";
import { useLanguage } from "./language";

const reasonKey = (reason: DropReason) => `copier.reason.${reason}` as const;

// Sounds the target really loses. "no-note" is expected in easier difficulties.
const lost = (r: CopyResult) => r.report.dropped.filter((d) => d.reason !== "no-note");

interface Loaded {
  diffs: Difficulty[];
  files: string[];
}

export interface CopySelection {
  source: string;
  target: string;
}

export function Copier({ loaded, preset, busy, writing, onOpenEditor, onApply }: {
  loaded: Loaded;
  preset?: CopySelection;
  busy: boolean;
  writing: boolean;
  onOpenEditor: () => void;
  onApply: (files: DifficultyWrite[]) => Promise<void>;
}) {
  const { t, tn } = useLanguage();
  const { flash } = useIsland();
  const [error, setError] = useState<string | null>(null);
  const { diffs } = loaded;
  const [sourceFile, setSource] = useState(() => {
    if (preset) return preset.source;
    const guess = guessSource(diffs.map((difficulty) => difficulty.map));
    const match = guess === undefined ? undefined : diffs[guess];
    return match && canReceiveHitsounds(match.map) ? match.file : "";
  });
  const [targets, setTargets] = useState(() => new Set(
    preset ? [preset.target] : diffs.filter(({ map }) => canReceiveHitsounds(map)).map(({ file }) => file),
  ));
  const [maniaStoryboard, setManiaStoryboard] = useState(true);
  const [done, setDone] = useState(false);

  const source = diffs.find((difficulty) => difficulty.file === sourceFile);
  const sourceMode = source && modeOf(source.map);
  const timingMismatches = useMemo(() => new Set(source ? diffs
    .filter((d) => d !== source && canReceiveHitsounds(d.map) && modeOf(d.map) === sourceMode && !sameBeatGrid(source.map, d.map))
    .map(({ file }) => file) : []), [diffs, source, sourceMode]);

  const results = useMemo(() => {
    if (!source) return new Map<number, CopyResult>();
    const chosen = diffs.flatMap((d, i) =>
      d !== source && targets.has(d.file) && !timingMismatches.has(d.file)
        && canReceiveHitsounds(d.map) && modeOf(d.map) === sourceMode ? [i] : [],
    );
    const plans = planCopy(
      source,
      chosen.map((i) => diffs[i]!),
      loaded.files,
      (map) => ({ ...defaultOptions(map), storyboardLeftovers: maniaStoryboard && modeOf(map) === Mode.Mania }),
    );
    return new Map(chosen.map((i, k) => [i, plans[k]!]));
  }, [diffs, loaded.files, source, sourceMode, targets, maniaStoryboard, timingMismatches]);

  const changed = [...results.values()].filter((r) => r.changed);
  const hasManiaTarget = sourceMode === Mode.Mania && diffs.some((d) => d !== source && modeOf(d.map) === Mode.Mania);

  function toggleTarget(file: string) {
    setDone(false);
    setTargets((current) => {
      const next = new Set(current);
      if (next.has(file)) next.delete(file);
      else next.add(file);
      return next;
    });
  }

  function chooseSource(file: string) {
    setDone(false);
    setSource(file);
  }

  async function apply() {
    if (busy || !changed.length) return;
    setError(null);
    setDone(false);
    try {
      await onApply(changed.map((r) => ({
        name: r.file,
        expected: diffs.find(({ file }) => file === r.file)!.text,
        text: r.text,
      })));
      setDone(true);
      flash({ label: t("copier.done") });
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <Stack gap="xs" maw={1000}>
      <DifficultyPicker
        diffs={diffs.filter(({ map }) => canReceiveHitsounds(map))}
        value={source?.file}
        disabled={busy}
        onChange={chooseSource}
      />
      {preset && <Text size="sm" c="dimmed">{t("copier.presetNote")}</Text>}
      <Paper className="workbench-panel" withBorder>
        <Table.ScrollContainer minWidth={570} type="native">
        <Table verticalSpacing={6} highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>{t("copier.column.difficulty")}</Table.Th>
              <Table.Th w={60} ta="center">{t("copier.column.mode")}</Table.Th>
              <Table.Th w={90} ta="center">{t("copier.column.copyTo")}</Table.Th>
              <Table.Th>{t("copier.column.status")}</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {diffs.map((d, i) => {
              const taiko = modeOf(d.map) === Mode.Taiko;
              const isSource = source === d;
              const differentMode = sourceMode !== undefined && modeOf(d.map) !== sourceMode;
              const differentTiming = timingMismatches.has(d.file);
              const result = results.get(i);
              return (
                <Table.Tr key={d.file}>
                  <Table.Td>
                    <DifficultyLabel difficulty={d} strong={isSource} />
                  </Table.Td>
                  <Table.Td><ModeIcon difficulty={d} /></Table.Td>
                  <Table.Td>
                    <Group justify="center">
                      <Tooltip label={taiko ? t("copier.taikoTooltip") : t("copier.sameModeTooltip")} disabled={!taiko && !differentMode}>
                        <Checkbox
                          checked={targets.has(d.file) && !isSource && !taiko && !differentMode && !differentTiming}
                          disabled={busy || isSource || taiko || differentMode || differentTiming}
                          onChange={() => toggleTarget(d.file)}
                          aria-label={t("copier.copyTo", { name: versionOf(d.map) })}
                        />
                      </Tooltip>
                    </Group>
                  </Table.Td>
                  <Table.Td>
                    {isSource ? (
                      <Text size="sm" c="dimmed">
                        {t("copier.source")}
                      </Text>
                    ) : differentTiming ? (
                      <Text size="xs" c="orange.3">{t("copier.timingDiffers")}</Text>
                    ) : result ? (
                      <ResultSummary result={result} />
                    ) : null}
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
        </Table.ScrollContainer>
      </Paper>

      {timingMismatches.size > 0 && (
        <Text size="xs" c="orange.3" role="status">{t("copier.timingRequired")}</Text>
      )}

      {hasManiaTarget && (
        <Switch
          checked={maniaStoryboard}
          disabled={busy}
          onChange={(e) => setManiaStoryboard(e.currentTarget.checked)}
          label={t("copier.keysound")}
          description={<>{t(maniaStoryboard ? "copier.keysoundOn" : "copier.keysoundOff")}<br />{t("copier.keysoundKept")}</>}
        />
      )}

      <Stack align="center" gap={5}>
        <Button
          leftSection={<IconDeviceFloppy size={16} />}
          disabled={busy || !source || changed.length === 0}
          loading={writing}
          onClick={apply}
        >
          {changed.length === 0
            ? t("copier.nothing")
            : tn("copier.apply", changed.length)}
        </Button>
        {!source && (
          <Text size="sm" c="dimmed">
            {t("copier.pickReference")}
          </Text>
        )}
        {changed.length > 0 && (
          <Text size="xs" c="orange.2">{t("copier.backupWarning")}</Text>
        )}
      </Stack>

      <DroppedList diffs={diffs} results={results} onOpenEditor={onOpenEditor} />

      {error && <Alert color="red" icon={<IconAlertTriangle />} title={t("copier.failed")}>{error}</Alert>}

      {done && (
        <Alert className="panel-enter" color="green" icon={<IconCheck />} title={t("copier.done")} />
      )}
    </Stack>
  );
}

function ResultSummary({ result }: { result: CopyResult }) {
  const { t } = useLanguage();
  if (!result.changed)
    return (
      <Text size="sm" c="dimmed">
        {t("copier.alreadyMatches")}
      </Text>
    );
  const { placed, storyboarded, dropped } = result.report;
  const missing = lost(result).length;
  const noNote = dropped.length - missing;
  return (
    <Group gap={6}>
      <Badge variant="default">{t("copier.onHitobjects", { count: placed })}</Badge>
      {storyboarded > 0 && <Badge variant="default">{t("copier.storyboard", { count: storyboarded })}</Badge>}
      {noNote > 0 && (
        <Badge variant="default" c="dimmed">
          {t("copier.withoutNote", { count: noNote })}
        </Badge>
      )}
      {missing > 0 && <Badge color="orange">{t("copier.lost", { count: missing })}</Badge>}
    </Group>
  );
}

function DroppedList({ diffs, results, onOpenEditor }: {
  diffs: Difficulty[];
  results: Map<number, CopyResult>;
  onOpenEditor: () => void;
}) {
  const { t, tn } = useLanguage();
  const withDrops = [...results].filter(([, r]) => r.report.dropped.length > 0);
  if (withDrops.length === 0) return null;
  return (
    <Paper className="workbench-panel" withBorder>
      <Accordion variant="default" chevronPosition="left">
        {withDrops.map(([i, r]) => (
          <Accordion.Item key={r.file} value={r.file}>
            <Accordion.Control>
              <Group gap="xs">
                <DifficultyLabel difficulty={diffs[i]!} />
                <Text size="sm" c="dimmed">{tn("copier.notCopied", r.report.dropped.length)}</Text>
                {lost(r).length > 0 && (
                  <Text span c="orange" size="sm">
                    {" "}
                    {t("copier.lostParen", { count: lost(r).length })}
                  </Text>
                )}
              </Group>
            </Accordion.Control>
            <Accordion.Panel>
              <ScrollArea.Autosize mah={280}>
                <Table fz="sm" verticalSpacing={2}>
                  <Table.Tbody>
                    {r.report.dropped.slice(0, 300).map((d, k) => (
                      <Table.Tr key={k}>
                        <Table.Td w={110} ff="monospace">
                          <Anchor href={`osu://edit/${timestamp(d.time)}`} size="sm" onClick={onOpenEditor}>
                            {timestamp(d.time)}
                          </Anchor>
                        </Table.Td>
                        <Table.Td>{d.sound}</Table.Td>
                        <Table.Td c={d.reason === "no-note" ? "dimmed" : "orange"}>{t(reasonKey(d.reason))}</Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </ScrollArea.Autosize>
              {r.report.dropped.length > 300 && (
                <Text size="xs" c="dimmed" mt="xs">
                  {t("copier.more", { count: r.report.dropped.length - 300 })}
                 </Text>
              )}
            </Accordion.Panel>
          </Accordion.Item>
        ))}
      </Accordion>
    </Paper>
  );
}
