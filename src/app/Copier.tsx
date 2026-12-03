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
import { timestamp } from "./format";
import { DifficultyLabel, DifficultyPicker, ModeIcon } from "./DifficultyLabel";

const REASON: Record<DropReason, string> = {
  "no-note": "no note at this time",
  "no-free-note": "chord has no free note",
  "skin-sample": "skin sample, can't be storyboarded",
  "missing-file": "sample file not in the folder",
  "slider-edge-volume": "slider edge keeps the slider's volume",
};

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

export function Copier({ loaded, preset, busy, writing, onApply }: {
  loaded: Loaded;
  preset?: CopySelection;
  busy: boolean;
  writing: boolean;
  onApply: (files: { name: string; text: string }[]) => Promise<string>;
}) {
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
  const [done, setDone] = useState<string | null>(null);

  const source = diffs.find((difficulty) => difficulty.file === sourceFile);
  const sourceMode = source && modeOf(source.map);

  const results = useMemo(() => {
    if (!source) return new Map<number, CopyResult>();
    const chosen = diffs.flatMap((d, i) =>
      d !== source && targets.has(d.file) && canReceiveHitsounds(d.map) && modeOf(d.map) === sourceMode ? [i] : [],
    );
    const plans = planCopy(
      source,
      chosen.map((i) => diffs[i]!),
      loaded.files,
      (map) => ({ ...defaultOptions(map), storyboardLeftovers: maniaStoryboard && modeOf(map) === Mode.Mania }),
    );
    return new Map(chosen.map((i, k) => [i, plans[k]!]));
  }, [diffs, loaded.files, source, sourceMode, targets, maniaStoryboard]);

  const changed = [...results.values()].filter((r) => r.changed);
  const hasManiaTarget = sourceMode === Mode.Mania && diffs.some((d) => d !== source && modeOf(d.map) === Mode.Mania);

  function toggleTarget(file: string) {
    setDone(null);
    setTargets((current) => {
      const next = new Set(current);
      if (next.has(file)) next.delete(file);
      else next.add(file);
      return next;
    });
  }

  function chooseSource(file: string) {
    setDone(null);
    setSource(file);
  }

  async function apply() {
    setError(null);
    setDone(null);
    try {
      const backup = await onApply(changed.map((r) => ({ name: r.file, text: r.text })));
      setDone(backup);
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
      {preset && <Text size="sm" c="dimmed">Review the copy preview before applying it to the selected difficulty.</Text>}
      <Paper className="workbench-panel" withBorder>
        <Table.ScrollContainer minWidth={570} type="native">
        <Table verticalSpacing={6} highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Difficulty</Table.Th>
              <Table.Th w={60} ta="center">Mode</Table.Th>
              <Table.Th w={90}>Copy to</Table.Th>
              <Table.Th>Status</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {diffs.map((d, i) => {
              const taiko = modeOf(d.map) === Mode.Taiko;
              const isSource = source === d;
              const differentMode = sourceMode !== undefined && modeOf(d.map) !== sourceMode;
              const result = results.get(i);
              return (
                <Table.Tr key={d.file}>
                  <Table.Td>
                    <DifficultyLabel difficulty={d} strong={isSource} />
                  </Table.Td>
                  <Table.Td><ModeIcon difficulty={d} /></Table.Td>
                  <Table.Td>
                    <Tooltip label={taiko ? "Taiko hitsounds decide note colour" : "Choose a reference in the same mode"} disabled={!taiko && !differentMode}>
                      <Checkbox
                        checked={targets.has(d.file) && !isSource && !taiko && !differentMode}
                        disabled={busy || isSource || taiko || differentMode}
                        onChange={() => toggleTarget(d.file)}
                        aria-label={`Copy to ${versionOf(d.map)}`}
                      />
                    </Tooltip>
                  </Table.Td>
                  <Table.Td>
                    {isSource ? (
                      <Text size="sm" c="dimmed">
                        source
                      </Text>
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

      {hasManiaTarget && (
        <Switch
          checked={maniaStoryboard}
          disabled={busy}
          onChange={(e) => setManiaStoryboard(e.currentTarget.checked)}
          label="Put sounds without a free note into the storyboard"
          description="Keysound workflow, mania difficulties only. Hitnormals are never storyboarded."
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
            ? "Nothing to copy"
            : `Copy hitsounds to ${changed.length} ${changed.length === 1 ? "difficulty" : "difficulties"}`}
        </Button>
        {!source && (
          <Text size="sm" c="dimmed">
            Pick the difficulty that holds the hitsounds.
          </Text>
        )}
      </Stack>

      <DroppedList diffs={diffs} results={results} />

      {error && <Alert color="red" icon={<IconAlertTriangle />} title="Couldn't copy hitsounds">{error}</Alert>}

      {done && (
        <Alert className="panel-enter" color="green" icon={<IconCheck />} title="Hitsounds copied">
          Previous versions were backed up to{" "}
          <Text span ff="monospace" size="sm">
            {done}
          </Text>
        </Alert>
      )}
    </Stack>
  );
}

function ResultSummary({ result }: { result: CopyResult }) {
  if (!result.changed)
    return (
      <Text size="sm" c="dimmed">
        already matches
      </Text>
    );
  const { placed, storyboarded, dropped } = result.report;
  const missing = lost(result).length;
  const noNote = dropped.length - missing;
  return (
    <Group gap={6}>
      <Badge variant="default">{placed} on notes</Badge>
      {storyboarded > 0 && <Badge variant="default">{storyboarded} storyboard</Badge>}
      {noNote > 0 && (
        <Badge variant="default" c="dimmed">
          {noNote} without a note
        </Badge>
      )}
      {missing > 0 && <Badge color="orange">{missing} lost</Badge>}
    </Group>
  );
}

function DroppedList({ diffs, results }: { diffs: Difficulty[]; results: Map<number, CopyResult> }) {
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
                <Text size="sm" c="dimmed">{r.report.dropped.length} sounds not copied</Text>
                {lost(r).length > 0 && (
                  <Text span c="orange" size="sm">
                    {" "}
                    ({lost(r).length} lost)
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
                          <Anchor href={`osu://edit/${timestamp(d.time)}`} size="sm">
                            {timestamp(d.time)}
                          </Anchor>
                        </Table.Td>
                        <Table.Td>{d.sound}</Table.Td>
                        <Table.Td c={d.reason === "no-note" ? "dimmed" : "orange"}>{REASON[d.reason]}</Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </ScrollArea.Autosize>
              {r.report.dropped.length > 300 && (
                <Text size="xs" c="dimmed" mt="xs">
                  and {r.report.dropped.length - 300} more
                 </Text>
              )}
            </Accordion.Panel>
          </Accordion.Item>
        ))}
      </Accordion>
    </Paper>
  );
}
