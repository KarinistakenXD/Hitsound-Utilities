import {
  Accordion,
  Alert,
  Anchor,
  Badge,
  Button,
  Checkbox,
  Group,
  Loader,
  Paper,
  Radio,
  ScrollArea,
  Stack,
  Switch,
  Table,
  Text,
  Title,
  Tooltip,
} from "@mantine/core";
import { IconAlertTriangle, IconCheck, IconCopy } from "@tabler/icons-react";
import { useEffect, useMemo, useState } from "react";
import { Mode, modeOf, versionOf } from "../core/beatmap";
import { defaultOptions, type DropReason } from "../core/copier";
import {
  canReceiveHitsounds,
  type CopyResult,
  type Difficulty,
  guessSource,
  loadDifficulties,
  planCopy,
} from "../core/mapset";
import { readMapset, writeDifficulties } from "./backend";
import { timestamp } from "./format";

const REASON: Record<DropReason, string> = {
  "no-note": "no note at this time",
  "no-free-note": "chord has no free note",
  "skin-sample": "skin sample, can't be storyboarded",
  "missing-file": "sample file not in the folder",
  "slider-edge-volume": "slider edge keeps the slider's volume",
};

// Sounds the target really loses. "no-note" is expected in easier difficulties.
const lost = (r: CopyResult) => r.report.dropped.filter((d) => d.reason !== "no-note");

const MODE_LABEL: Record<Mode, string> = {
  [Mode.Standard]: "osu!",
  [Mode.Taiko]: "taiko",
  [Mode.Catch]: "catch",
  [Mode.Mania]: "mania",
};

interface Loaded {
  diffs: Difficulty[];
  files: string[];
}

export function Copier({ dir, onWritten }: { dir: string; onWritten: () => void }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState<number | null>(null);
  const [targets, setTargets] = useState<Set<number>>(new Set());
  const [maniaStoryboard, setManiaStoryboard] = useState(true);
  const [writing, setWriting] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  async function load() {
    try {
      const mapset = await readMapset(dir);
      // Object count is a decent stand-in for difficulty order without star ratings.
      const diffs = loadDifficulties(mapset.osu).sort((a, b) => a.map.hitObjects.length - b.map.hitObjects.length);
      const guess = guessSource(diffs.map((d) => d.map)) ?? null;
      setLoaded({ diffs, files: mapset.files });
      setSource(guess);
      setTargets(new Set(diffs.flatMap((d, i) => (i !== guess && canReceiveHitsounds(d.map) ? [i] : []))));
      setError(null);
    } catch (e) {
      setError(String(e));
    }
  }

  useEffect(() => {
    load();
  }, [dir]);

  const results = useMemo(() => {
    if (!loaded || source === null) return new Map<number, CopyResult>();
    const chosen = [...targets].filter((i) => i !== source);
    const plans = planCopy(
      loaded.diffs[source]!,
      chosen.map((i) => loaded.diffs[i]!),
      loaded.files,
      (map) => ({ ...defaultOptions(map), storyboardLeftovers: maniaStoryboard && modeOf(map) === Mode.Mania }),
    );
    return new Map(chosen.map((i, k) => [i, plans[k]!]));
  }, [loaded, source, targets, maniaStoryboard]);

  if (error)
    return (
      <Alert color="red" icon={<IconAlertTriangle />} title="Couldn't read this mapset">
        {error}
      </Alert>
    );
  if (!loaded) return <Loader />;

  const { diffs } = loaded;
  const meta = diffs[0]?.map.metadata;
  const changed = [...results.values()].filter((r) => r.changed);
  const hasManiaTarget = diffs.some((d, i) => i !== source && modeOf(d.map) === Mode.Mania);

  function toggleTarget(i: number) {
    setDone(null);
    setTargets((current) => {
      const next = new Set(current);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  }

  function chooseSource(i: number) {
    setDone(null);
    setSource(i);
  }

  async function apply() {
    setWriting(true);
    try {
      const backup = await writeDifficulties(
        dir,
        changed.map((r) => ({ name: r.file, text: r.text })),
      );
      setDone(backup);
      await load();
      onWritten();
    } catch (e) {
      setError(String(e));
    } finally {
      setWriting(false);
    }
  }

  return (
    <Stack gap="md" maw={1000}>
      <div>
        <Title order={3}>
          {meta?.get("Artist")} - {meta?.get("Title")}
        </Title>
        <Text size="sm" c="dimmed">
          mapped by {meta?.get("Creator")} · {diffs.length} difficulties
        </Text>
      </div>

      <Paper withBorder>
        <Table verticalSpacing="xs" highlightOnHover>
          <Table.Thead>
            <Table.Tr>
              <Table.Th w={70}>Source</Table.Th>
              <Table.Th w={70}>Copy to</Table.Th>
              <Table.Th>Difficulty</Table.Th>
              <Table.Th w={110}>Mode</Table.Th>
              <Table.Th w={330}>Result</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {diffs.map((d, i) => {
              const taiko = modeOf(d.map) === Mode.Taiko;
              const result = results.get(i);
              const keys = d.map.difficulty.get("CircleSize");
              return (
                <Table.Tr key={d.file}>
                  <Table.Td>
                    <Radio
                      checked={source === i}
                      onChange={() => chooseSource(i)}
                      aria-label={`Use ${versionOf(d.map)} as source`}
                    />
                  </Table.Td>
                  <Table.Td>
                    <Tooltip label="Taiko hitsounds decide note colour, so they are never copied" disabled={!taiko}>
                      <Checkbox
                        checked={targets.has(i) && source !== i && !taiko}
                        disabled={source === i || taiko}
                        onChange={() => toggleTarget(i)}
                        aria-label={`Copy to ${versionOf(d.map)}`}
                      />
                    </Tooltip>
                  </Table.Td>
                  <Table.Td>
                    <Text size="sm" fw={source === i ? 600 : 400}>
                      {versionOf(d.map)}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <Badge variant="light" color={taiko ? "gray" : "sky"}>
                      {MODE_LABEL[modeOf(d.map)]}
                      {modeOf(d.map) === Mode.Mania && ` ${keys}K`}
                    </Badge>
                  </Table.Td>
                  <Table.Td>
                    {source === i ? (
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
      </Paper>

      {hasManiaTarget && (
        <Switch
          checked={maniaStoryboard}
          onChange={(e) => setManiaStoryboard(e.currentTarget.checked)}
          label="Put sounds without a free note into the storyboard"
          description="Keysound workflow, mania difficulties only. Hitnormals are never storyboarded."
        />
      )}

      <Group>
        <Button
          leftSection={<IconCopy size={16} />}
          disabled={source === null || changed.length === 0}
          loading={writing}
          onClick={apply}
        >
          {changed.length === 0
            ? "Nothing to copy"
            : `Copy hitsounds to ${changed.length} ${changed.length === 1 ? "difficulty" : "difficulties"}`}
        </Button>
        {source === null && (
          <Text size="sm" c="dimmed">
            Pick the difficulty that holds the hitsounds.
          </Text>
        )}
      </Group>

      <DroppedList diffs={diffs} results={results} />

      {done && (
        <Alert color="green" icon={<IconCheck />} title="Hitsounds copied">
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
    <Paper withBorder>
      <Accordion variant="default" chevronPosition="left">
        {withDrops.map(([i, r]) => (
          <Accordion.Item key={r.file} value={r.file}>
            <Accordion.Control>
              <Text size="sm">
                {versionOf(diffs[i]!.map)}: {r.report.dropped.length} sounds not copied
                {lost(r).length > 0 && (
                  <Text span c="orange" size="sm">
                    {" "}
                    ({lost(r).length} lost)
                  </Text>
                )}
              </Text>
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
