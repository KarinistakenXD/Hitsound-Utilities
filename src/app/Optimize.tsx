import { Accordion, Alert, Badge, Group, List, Loader, Paper, ScrollArea, Stack, Table, Text } from "@mantine/core";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Difficulty } from "../core/mapset";
import { describeSample, formatBytes, isSampleUsed, type SampleHint, type SampleInfo, sampleHints, sizeSummary, usedSampleStems } from "../core/sample-size";
import { currentKbps, type OptimizeOptions, planEncode } from "../core/optimize-plan";
import { formatCounts as countFormats, formatIssues, noteSampleStems } from "../core/sample-formats";
import { inTauri, readMapsetMedia } from "./backend";
import { canEstimate, useEncodeEstimates } from "./encode-estimates";
import { OptimizeReduce } from "./OptimizeReduce";
import { useLanguage } from "./language";

interface Row extends SampleInfo {
  hints: SampleHint[];
  unreadable?: boolean;
}


export function Optimize({ dir, active, loaded }: {
  dir: string;
  active: boolean;
  loaded: { diffs: Difficulty[]; files: string[] } | null;
}) {
  const { t } = useLanguage();
  const [rows, setRows] = useState<Row[] | null>(null);
  const scanned = useRef<unknown>(null);
  const diffs = loaded?.diffs;
  const files = loaded?.files;

  const used = useMemo(() => usedSampleStems(diffs?.map(({ map }) => map) ?? []), [diffs]);
  // Ratings replace the difficulty list without changing its files, so key the scan on the song names.
  const musicNames = (diffs ?? []).map(({ map }) =>
    map.general.get("AudioFilename")?.trim().replaceAll("\\", "/").replace(/^(?:\.\/)+/, "").toLowerCase() ?? "").join("\0");
  const samples = useMemo(() => {
    const music = new Set(musicNames.split("\0"));
    return (files ?? []).filter((file) => /\.(wav|ogg|mp3)$/i.test(file) && !music.has(file.toLowerCase()));
  }, [files, musicNames]);
  const hasOsb = files?.some((file) => /\.osb$/i.test(file)) ?? false;

  useEffect(() => {
    if (!active || !files || scanned.current === samples) return;
    let current = true;
    setRows(null);
    const read = async () => {
      const found: Row[] = [];
      let next = 0;
      // A few reads at a time, as Sample delay does, so a large mapset does not queue every file.
      await Promise.all(Array.from({ length: Math.min(samples.length, 4) }, async () => {
        while (current && next < samples.length) {
          const file = samples[next++]!;
          try {
            const bytes = new Uint8Array(await readMapsetMedia(dir, file));
            found.push({ ...describeSample(file, bytes), hints: sampleHints(bytes) });
          } catch {
            found.push({ file, size: 0, format: "unknown", hints: [], unreadable: true });
          }
        }
      }));
      if (current) {
        found.sort((a, b) => b.size - a.size || a.file.localeCompare(b.file));
        scanned.current = samples;
        setRows(found);
      }
    };
    void read();
    return () => { current = false; };
  }, [active, dir, files, samples]);

  const summary = rows && sizeSummary(rows.filter((row) => !row.unreadable), used);

  const [options, setOptions] = useState<OptimizeOptions>({ ogg: "keep", convert: null });
  const lowerFiles = useMemo(() => new Set((files ?? []).map((file) => file.toLowerCase())), [files]);
  const readable = useMemo(() => (rows ?? []).filter((row) => !row.unreadable), [rows]);
  const plans = useMemo(() => new Map(readable.map((row) => [row.file, planEncode(row, options, lowerFiles)] as const)),
    [readable, options, lowerFiles]);
  const estimate = useEncodeEstimates(dir, rows, plans, active);
  const counts = useMemo(() => countFormats(readable), [readable]);
  const issues = useMemo(() => formatIssues(readable, noteSampleStems(diffs?.map(({ map }) => map) ?? [])), [readable, diffs]);
  const convertCounts = useMemo(() => {
    const count = (to: "ogg" | "wav") => readable.filter((row) => {
      const plan = planEncode(row, { ogg: "keep", convert: to === "ogg" ? { to, kbps: 128 } : { to } }, lowerFiles);
      return plan !== null && "to" in plan;
    }).length;
    return { ogg: count("ogg"), wav: count("wav") };
  }, [readable, lowerFiles]);

  // Totals over the files the settings would change. A conversion counts its real size, even
  // when larger; a lower-bitrate OGG that would grow is kept as it is.
  const change = { planned: 0, done: 0, before: 0, after: 0, waiting: false };
  for (const row of readable) {
    const plan = plans.get(row.file);
    if (!plan || !("to" in plan)) continue;
    change.planned++;
    if (!canEstimate(plan)) change.waiting = true;
    const result = estimate(row.file, plan);
    if (!result) continue;
    change.done++;
    change.before += row.size;
    const converting = plan.output !== row.file;
    change.after += "size" in result ? (converting ? result.size : Math.min(result.size, row.size)) : row.size;
  }
  const delta = change.after - change.before;

  // A diff-style change: green when smaller, red when larger, a dimmed ±0 when it stays.
  const unchanged = (reason: string) => <Text size="sm" c="dimmed" title={reason} aria-label={reason}>±0</Text>;
  function sizeChange(before: number, after: number) {
    const delta = after - before;
    if (delta === 0) return <Text size="xs" c="dimmed">±0</Text>;
    return <Text size="xs" fw={600} c={delta < 0 ? "teal.4" : "red.4"} style={{ whiteSpace: "nowrap" }}>{delta < 0 ? "−" : "+"}{formatBytes(Math.abs(delta))}</Text>;
  }

  function describeAfter(row: Row) {
    const plan = plans.get(row.file);
    if (!plan) return <Text size="sm" c="dimmed">—</Text>;
    if ("skip" in plan) {
      return plan.skip === "name-taken"
        ? <Badge size="sm" variant="light" color="orange">{t("optimize.skip.name-taken")}</Badge>
        : unchanged(t("optimize.skip.not-lower"));
    }
    const result = estimate(row.file, plan);
    if (!result) return canEstimate(plan) ? <Loader size={12} aria-label={t("optimize.estimatingFile")} /> : <Text size="sm" c="dimmed">—</Text>;
    if ("error" in result) return <Text size="xs" c="red.4" title={result.error}>{t("optimize.encodeFailed")}</Text>;
    const converting = plan.output !== row.file;
    // A lower-bitrate OGG that would come out larger is kept as it is.
    if (!converting && result.size >= row.size) return unchanged(t("optimize.noSaving"));
    return (
      <Stack gap={0} align="flex-end">
        <Text size="sm" style={{ whiteSpace: "nowrap" }}>{formatBytes(result.size)}</Text>
        {sizeChange(row.size, result.size)}
        {converting && <Text size="xs" c="dimmed" style={{ overflowWrap: "anywhere" }}>{plan.output}</Text>}
      </Stack>
    );
  }

  function describeFormat(row: Row) {
    if (row.format === "unknown") return row.unreadable ? t("optimize.unreadable") : "—";
    const parts = [row.format.toUpperCase()];
    if (row.bits) parts.push(`${row.bits}-bit${row.encoding === "float" ? " float" : ""}`);
    if (row.rate) parts.push(`${(row.rate / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} kHz`);
    if (row.channels) parts.push(row.channels === 1 ? t("optimize.mono") : row.channels === 2 ? t("optimize.stereo") : `${row.channels} ch`);
    const kbps = currentKbps(row);
    if (kbps) parts.push(`${kbps} kbps`);
    return parts.join(" · ");
  }

  return (
    <Stack gap="sm">
      {issues.length > 0 && (
        <Alert color="orange" variant="light" title={t("optimize.issues.title")}>
          <List size="xs" spacing={4}>
            {issues.map(({ kind, files: names }) => (
              <List.Item key={kind}>
                <Text size="xs" span fw={600}>{t(`optimize.issue.${kind}`)}</Text>{" "}
                <Text size="xs" span c="orange.1" style={{ overflowWrap: "anywhere" }}>
                  {names.slice(0, 6).join(", ")}{names.length > 6 ? ` ${t("optimize.issues.more", { count: names.length - 6 })}` : ""}
                </Text>
              </List.Item>
            ))}
          </List>
        </Alert>
      )}
      <Accordion variant="separated" multiple defaultValue={["reduce", "sizes"]}>
        <Accordion.Item value="reduce" className="workbench-check">
          <Accordion.Control>
            <Group justify="space-between" gap="xs">
              <Text size="sm" fw={600}>{t("optimize.reduce.title")}</Text>
              {change.done > 0 && delta !== 0 && (
                <Badge variant="light" color={delta < 0 ? "teal" : "orange"}>
                  {delta < 0 ? t("optimize.saves", { size: formatBytes(-delta) }) : t("optimize.grows", { size: formatBytes(delta) })}
                </Badge>
              )}
            </Group>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap="sm">
              {rows ? <OptimizeReduce options={options} onChange={setOptions} counts={counts} changes={convertCounts} />
                : <Text size="xs" c="dimmed">{t("optimize.scanning")}</Text>}
              {readable.length > 0 && <Text size="xs" c="dimmed" role="status">
                {change.planned === 0 ? t("optimize.noChanges")
                  : change.waiting && !inTauri ? t("optimize.desktopOnly")
                  : change.done < change.planned ? t("optimize.estimating", { done: change.done, total: change.planned })
                  : t(delta <= 0 ? "optimize.estimate" : "optimize.estimateGrows",
                    { before: formatBytes(change.before), after: formatBytes(change.after), saved: formatBytes(Math.abs(delta)) })}
              </Text>}
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>
        <Accordion.Item value="sizes" className="workbench-check">
          <Accordion.Control>
            <Group justify="space-between" gap="xs">
              <Text size="sm" fw={600}>{t("optimize.title")}</Text>
              <Badge variant="light" color="gray">{summary ? formatBytes(summary.total) : t("optimize.scanning")}</Badge>
            </Group>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap={6}>
              {!rows ? <Text size="sm" c="dimmed" role="status">{t("optimize.scanning")}</Text>
                : rows.length === 0 ? <Text size="sm" c="dimmed">{t("optimize.empty")}</Text> : (
                  <>
                    {summary && (
                      <Group gap="md">
                        <Text size="xs" c="dimmed">{t("optimize.used", { size: formatBytes(summary.used) })}</Text>
                        {summary.unusedCount > 0 && (
                          <Text size="xs" c="dimmed">{t("optimize.unused", { size: formatBytes(summary.unused), count: summary.unusedCount })}</Text>
                        )}
                      </Group>
                    )}
                    <Paper className="workbench-panel" withBorder>
                      {/* A fixed height keeps long keysound sets from stretching the page. */}
                      <ScrollArea.Autosize mah={300} type="auto">
                        <Table verticalSpacing={6} highlightOnHover stickyHeader miw={600}>
                          <Table.Thead>
                            <Table.Tr>
                              <Table.Th>{t("optimize.column.file")}</Table.Th>
                              <Table.Th>{t("optimize.column.format")}</Table.Th>
                              <Table.Th ta="right">{t("optimize.column.size")}</Table.Th>
                              <Table.Th ta="right">{t("optimize.column.after")}</Table.Th>
                              <Table.Th>{t("optimize.column.notes")}</Table.Th>
                            </Table.Tr>
                          </Table.Thead>
                          <Table.Tbody>
                            {rows.map((row) => (
                              <Table.Tr key={row.file}>
                                <Table.Td><Text size="sm" style={{ overflowWrap: "anywhere" }}>{row.file}</Text></Table.Td>
                                <Table.Td><Text size="xs" c="dimmed">{describeFormat(row)}</Text></Table.Td>
                                <Table.Td ta="right"><Text size="sm" style={{ whiteSpace: "nowrap" }}>{row.unreadable ? "—" : formatBytes(row.size)}</Text></Table.Td>
                                <Table.Td ta="right">{describeAfter(row)}</Table.Td>
                                <Table.Td>
                                  <Group gap={4}>
                                    {!isSampleUsed(row.file, used) && <Badge size="sm" variant="light" color="gray">{t("optimize.hint.unused")}</Badge>}
                                    {row.hints.map((hint) => (
                                      <Badge key={hint} size="sm" variant="light" color="orange">{t(`optimize.hint.${hint}`)}</Badge>
                                    ))}
                                  </Group>
                                </Table.Td>
                              </Table.Tr>
                            ))}
                          </Table.Tbody>
                        </Table>
                      </ScrollArea.Autosize>
                    </Paper>
                    {hasOsb && <Text size="xs" c="dimmed">{t("optimize.osbNote")}</Text>}
                  </>
                )}
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>
      </Accordion>
      <Text size="xs" c="dimmed">{t("optimize.readOnly")}</Text>
    </Stack>
  );
}
