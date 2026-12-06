import { Accordion, Alert, Anchor, Badge, Button, Group, List, Loader, Modal, Paper, ScrollArea, Stack, Table, Text } from "@mantine/core";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Difficulty } from "../core/mapset";
import { describeSample, formatBytes, isSampleUsed, type SampleHint, type SampleInfo, sampleHints, sizeSummary, usedSampleStems } from "../core/sample-size";
import { bitrateCeiling, currentKbps, deletionsWith, type FileOverride, type OptimizeOptions, optionsFor, planEncode } from "../core/optimize-plan";
import { formatCounts as countFormats, formatIssues, noteSampleStems } from "../core/sample-formats";
import { mappedLength, unusedDeletions, uploadLimit } from "../core/mapset-cleanup";
import { inTauri, mapsetSize, readMapsetMedia } from "./backend";
import { canEstimate, useEncodeEstimates } from "./encode-estimates";
import { useIsland, useIslandActivity } from "./island-state";
import { useLanguage } from "./language";
import { useReducedMotion } from "./motion";
import { type ApplyResult, referenceChanges, type SampleChange } from "./optimize-apply";
import { dialogMotion } from "./theme";
import { OptimizeReduce } from "./OptimizeReduce";
import { ProgressLine } from "./ProgressLine";
import { UploadLimit } from "./UploadLimit";

interface Row extends SampleInfo {
  hints: SampleHint[];
  unreadable?: boolean;
}


const CONFIRM_SECONDS = 3;

export function Optimize({ dir, active, loaded, busy, onApply }: {
  dir: string;
  active: boolean;
  loaded: { diffs: Difficulty[]; files: string[]; osb?: { name: string; text: string }[] } | null;
  busy: boolean;
  /** Writes the changes; absent in the browser preview. */
  onApply?: (changes: SampleChange[], onProgress: (done: number, total: number) => void, deletions: string[]) => Promise<ApplyResult>;
}) {
  const { t, tn } = useLanguage();
  const reducedMotion = useReducedMotion();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [scanned, setScanned] = useState(0);
  const scannedFor = useRef<unknown>(null);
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
    if (!active || !files || scannedFor.current === samples) return;
    let current = true;
    setRows(null);
    setScanned(0);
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
          if (current) setScanned(found.length);
        }
      }));
      if (current) {
        found.sort((a, b) => b.size - a.size || a.file.localeCompare(b.file));
        scannedFor.current = samples;
        setRows(found);
      }
    };
    void read();
    return () => { current = false; };
  }, [active, dir, files, samples]);

  const summary = rows && sizeSummary(rows.filter((row) => !row.unreadable), used);

  // The whole folder counts toward the upload limit: song, images, video and samples.
  const [folderBytes, setFolderBytes] = useState<number | null>(null);
  useEffect(() => {
    if (!active || !loaded) return;
    let current = true;
    mapsetSize(dir).then((bytes) => { if (current) setFolderBytes(bytes); }, () => { if (current) setFolderBytes(null); });
    return () => { current = false; };
  }, [active, dir, loaded]);
  const limit = useMemo(() => uploadLimit(mappedLength(diffs?.map(({ map }) => map) ?? [])), [diffs]);

  const [options, setOptions] = useState<OptimizeOptions>({ ogg: "keep", convert: null });
  const lowerFiles = useMemo(() => new Set((files ?? []).map((file) => file.toLowerCase())), [files]);
  const readable = useMemo(() => (rows ?? []).filter((row) => !row.unreadable), [rows]);
  const texts = useMemo(() => [...(diffs ?? []).map(({ file, text }) => ({ name: file, text })), ...(loaded?.osb ?? [])], [diffs, loaded?.osb]);
  // Unused samples nothing names can be deleted; deleting one replaces any other change to it.
  const cleanup = useMemo(() => unusedDeletions(readable, used, texts), [readable, used, texts]);
  const [deleteUnused, setDeleteUnused] = useState(false);
  // Files given their own settings from the size table; the rest follow the mapset choices.
  const [overrides, setOverrides] = useState(() => new Map<string, FileOverride>());
  const [editing, setEditing] = useState<string | null>(null);
  const deleting = useMemo(() => {
    const chosen = new Set(deletionsWith(cleanup.deletable.map(({ file }) => file), deleteUnused, overrides));
    return cleanup.deletable.filter(({ file }) => chosen.has(file));
  }, [deleteUnused, cleanup, overrides]);
  const deletingNames = useMemo(() => new Set(deleting.map(({ file }) => file)), [deleting]);
  const deletedBytes = deleting.reduce((total, { size }) => total + size, 0);
  const plans = useMemo(() => new Map(readable.filter((row) => !deletingNames.has(row.file))
    .map((row) => [row.file, planEncode(row, optionsFor(row.file, options, overrides), lowerFiles)] as const)), [readable, options, overrides, lowerFiles, deletingNames]);
  const estimate = useEncodeEstimates(dir, rows, plans, active);
  const counts = useMemo(() => countFormats(readable), [readable]);
  const ceiling = useMemo(() => bitrateCeiling(readable), [readable]);
  const issues = useMemo(() => formatIssues(readable, noteSampleStems(diffs?.map(({ map }) => map) ?? [])), [readable, diffs]);
  const convertCounts = useMemo(() => convertible(readable, lowerFiles), [readable, lowerFiles]);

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
  change.before += deletedBytes;
  const delta = change.after - change.before;
  const estimating = change.planned > 0 && change.done < change.planned && !(change.waiting && !inTauri);
  const reading = !rows && samples.length > 0;

  // Long work also shows in the title-bar island, so it stays visible while scrolling.
  useIslandActivity("optimize", !active ? null
    : reading ? { label: t("optimize.island.reading"), detail: `${scanned}/${samples.length}`, progress: scanned / samples.length }
    : estimating ? { label: t("optimize.island.estimating"), detail: `${change.done}/${change.planned}`, progress: change.done / change.planned }
    : null);
  // When an estimate finishes, the island briefly shows what it came to.
  const { flash } = useIsland();
  const wasEstimating = useRef(false);
  useEffect(() => {
    if (wasEstimating.current && !estimating && active && change.planned > 0 && delta !== 0) {
      flash(delta < 0
        ? { label: t("optimize.saves", { size: formatBytes(-delta) }), tone: "done" }
        : { label: t("optimize.grows", { size: formatBytes(delta) }), tone: "warn" });
    }
    wasEstimating.current = estimating;
  }, [estimating, active, change.planned, delta, flash, t]);

  // What Apply would write: every estimated change, except re-encodes that wouldn't save.
  const ready: SampleChange[] = readable.flatMap((row) => {
    const plan = plans.get(row.file);
    if (!plan || !("to" in plan)) return [];
    const result = estimate(row.file, plan);
    if (!result || "error" in result) return [];
    return plan.output !== row.file || result.size < row.size ? [{ info: row, target: plan }] : [];
  });
  const [confirming, setConfirming] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(CONFIRM_SECONDS);
  const [applying, setApplying] = useState<{ done: number; total: number } | null>(null);
  const [outcome, setOutcome] = useState<ApplyResult | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  useEffect(() => {
    if (!confirming) return;
    setSecondsLeft(CONFIRM_SECONDS);
    const started = performance.now();
    const timer = window.setInterval(() => {
      const left = Math.max(0, CONFIRM_SECONDS - Math.floor((performance.now() - started) / 1000));
      setSecondsLeft(left);
      if (!left) window.clearInterval(timer);
    }, 200);
    return () => window.clearInterval(timer);
  }, [confirming]);
  useIslandActivity("optimize-apply", applying && {
    label: t("optimize.apply.island"), detail: `${applying.done}/${applying.total}`, progress: applying.done / Math.max(1, applying.total),
  });

  const renameCount = useMemo(() => (confirming ? referenceChanges(ready, texts).length : 0), [confirming, ready, texts]);
  const toOgg = ready.filter(({ info, target }) => target.to === "ogg" && target.output !== info.file);
  const toWav = ready.filter(({ target }) => target.to === "wav");
  const reencode = ready.filter(({ info, target }) => target.output === info.file);
  const pending = ready.length + deleting.length;
  const canApply = Boolean(onApply) && pending > 0 && !estimating && !applying && !busy;

  async function apply() {
    if (!onApply || secondsLeft > 0) return;
    const changes = ready;
    const removals = deleting.map(({ file }) => file);
    setConfirming(false);
    setOutcome(null);
    setApplyError(null);
    setApplying({ done: 0, total: changes.length + removals.length });
    try {
      const result = await onApply(changes, (done, total) => setApplying({ done, total }), removals);
      setOutcome(result);
      setDeleteUnused(false);
      setOverrides(new Map());
      flash(result.failed.length
        ? { label: t("optimize.apply.someFailed"), tone: "warn" }
        : { label: tn("optimize.apply.done", result.changed + result.deleted), tone: "done" });
    } catch (error) {
      setApplyError(error instanceof Error ? error.message : String(error));
    } finally {
      setApplying(null);
    }
  }

  // A diff-style change: green when smaller, red when larger, a dimmed ±0 when it stays.
  const unchanged = (reason: string) => <Text size="sm" c="dimmed" title={reason} aria-label={reason}>±0</Text>;
  function sizeChange(before: number, after: number) {
    const delta = after - before;
    if (delta === 0) return <Text size="xs" c="dimmed">±0</Text>;
    return <Text size="xs" fw={600} c={delta < 0 ? "teal.4" : "red.4"} style={{ whiteSpace: "nowrap" }}>{delta < 0 ? "−" : "+"}{formatBytes(Math.abs(delta))}</Text>;
  }

  function describeAfter(row: Row) {
    if (deletingNames.has(row.file)) {
      return (
        <Stack gap={0} align="flex-end">
          <Text size="sm" c="dimmed">{t("optimize.deleted")}</Text>
          {sizeChange(row.size, 0)}
        </Stack>
      );
    }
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
              {(change.done > 0 || deleting.length > 0) && delta !== 0 && (
                <Badge variant="light" color={delta < 0 ? "teal" : "orange"}>
                  {delta < 0 ? t("optimize.saves", { size: formatBytes(-delta) }) : t("optimize.grows", { size: formatBytes(delta) })}
                </Badge>
              )}
            </Group>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap="sm">
              {folderBytes !== null && folderBytes > 0 && (
                <UploadLimit size={folderBytes} limit={limit}
                  after={change.planned > 0 && change.done < change.planned ? undefined : folderBytes + delta}
                  onConvert={convertCounts.ogg > 0 && options.convert?.to !== "ogg"
                    ? () => setOptions((current) => ({ ...current, convert: { to: "ogg", kbps: 128 } })) : undefined}
                  onDeleteUnused={cleanup.deletable.length > 0 && !deleteUnused ? () => setDeleteUnused(true) : undefined} />
              )}
              {rows ? <OptimizeReduce options={options} onChange={setOptions} counts={counts} changes={convertCounts} ceiling={ceiling}
                unused={{
                  deletable: cleanup.deletable.length,
                  bytes: cleanup.deletable.reduce((total, { size }) => total + size, 0),
                  kept: cleanup.kept,
                  on: deleteUnused,
                  onChange: setDeleteUnused,
                }} />
                : <Text size="xs" c="dimmed">{t("optimize.scanning")}</Text>}
              {estimating && <ProgressLine value={change.done / change.planned} label={t("optimize.island.estimating")} />}
              {applying && <ProgressLine value={applying.done / Math.max(1, applying.total)} label={t("optimize.apply.island")} />}
              {readable.length > 0 && <Text size="xs" c="dimmed" role="status">
                {change.planned === 0 && !deleting.length ? t("optimize.noChanges")
                  : change.waiting && !inTauri ? t("optimize.desktopOnly")
                  : change.done < change.planned ? t("optimize.estimating", { done: change.done, total: change.planned })
                  : t(delta <= 0 ? "optimize.estimate" : "optimize.estimateGrows",
                    { before: formatBytes(change.before), after: formatBytes(change.after), saved: formatBytes(Math.abs(delta)) })}
              </Text>}
              {pending > 0 && (
                <Group gap="sm">
                  <Button size="xs" disabled={!canApply} loading={Boolean(applying)} onClick={() => setConfirming(true)}>
                    {t("optimize.apply.button")}
                  </Button>
                  {!onApply && <Text size="xs" c="dimmed">{t("optimize.apply.desktopOnly")}</Text>}
                </Group>
              )}
              {applyError && <Alert color="red" variant="light" title={t("optimize.apply.someFailed")}>{applyError}</Alert>}
              {outcome && (
                <Alert className="panel-enter" color={outcome.failed.length ? "orange" : "teal"} variant="light"
                  title={outcome.failed.length ? t("optimize.apply.someFailed") : tn("optimize.apply.done", outcome.changed)}>
                  <Stack gap={4}>
                    <Text size="xs">{t("optimize.apply.summary", { changed: outcome.changed, renamed: outcome.renamed })}</Text>
                    {outcome.deleted > 0 && <Text size="xs">{tn("optimize.apply.deleted", outcome.deleted)}</Text>}
                    {outcome.kept > 0 && <Text size="xs" c="dimmed">{tn("optimize.apply.kept", outcome.kept)}</Text>}
                    {outcome.failed.map(({ file, message }) => (
                      <Text key={file} size="xs" style={{ overflowWrap: "anywhere" }}><b>{file}</b> {message}</Text>
                    ))}
                  </Stack>
                </Alert>
              )}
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
              {!rows ? (
                <Stack gap={6} role="status">
                  <Text size="sm" c="dimmed">{t("optimize.scanning")}{reading ? ` ${scanned}/${samples.length}` : ""}</Text>
                  {reading && <ProgressLine value={scanned / samples.length} label={t("optimize.island.reading")} />}
                </Stack>
              )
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
                    <Paper className="workbench-panel panel-enter" withBorder>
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
                                <Table.Td>
                                  {row.unreadable || row.format === "unknown" || row.blank
                                    ? <Text size="sm" style={{ overflowWrap: "anywhere" }}>{row.file}</Text>
                                    : <Anchor component="button" type="button" size="sm" ta="left" style={{ overflowWrap: "anywhere" }}
                                        title={t("optimize.file.open")} onClick={() => setEditing(row.file)}>{row.file}</Anchor>}
                                </Table.Td>
                                <Table.Td><Text size="xs" c="dimmed">{describeFormat(row)}</Text></Table.Td>
                                <Table.Td ta="right"><Text size="sm" style={{ whiteSpace: "nowrap" }}>{row.unreadable ? "—" : formatBytes(row.size)}</Text></Table.Td>
                                <Table.Td ta="right">{describeAfter(row)}</Table.Td>
                                <Table.Td>
                                  <Group gap={4}>
                                    {overrides.has(row.file) && <Badge size="sm" variant="light" color="blue">{t("optimize.file.own")}</Badge>}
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
      {(() => {
        const row = readable.find(({ file }) => file === editing);
        const own = row && overrides.get(row.file);
        const set = (change: Partial<FileOverride>) => {
          if (!row) return;
          setOverrides((current) => new Map(current).set(row.file, {
            options: optionsFor(row.file, options, current), delete: current.get(row.file)?.delete, ...change,
          }));
        };
        const deletable = row && cleanup.deletable.some(({ file }) => file === row.file);
        const kept = row ? cleanup.kept.filter(({ file }) => file === row.file) : [];
        return (
          <Modal opened={Boolean(row)} centered onClose={() => setEditing(null)} title={row?.file}
            classNames={{ content: "workbench-modal" }} transitionProps={dialogMotion(reducedMotion)}
            styles={{ title: { fontWeight: 600, overflowWrap: "anywhere" } }}>
            {row && (
              <Stack gap="sm">
                <Group justify="space-between" gap="xs" wrap="nowrap" align="flex-start">
                  <Text size="xs" c="dimmed">{describeFormat(row)} · {formatBytes(row.size)}</Text>
                  {describeAfter(row)}
                </Group>
                <Text size="xs" c="dimmed">{own ? t("optimize.file.ownNote") : t("optimize.file.mapsetNote")}</Text>
                <OptimizeReduce options={optionsFor(row.file, options, overrides)} onChange={(next) => set({ options: next })}
                  counts={countFormats([row])} changes={convertible([row], lowerFiles)} ceiling={bitrateCeiling([row])}
                  unused={deletable || kept.length ? {
                    deletable: deletable ? 1 : 0, bytes: row.size, kept,
                    on: deletingNames.has(row.file), onChange: (on) => set({ delete: on }),
                  } : undefined} />
                <Group justify="flex-end" gap="xs">
                  <Button variant="default" size="xs" disabled={!own} onClick={() => setOverrides((current) => {
                    const next = new Map(current);
                    next.delete(row.file);
                    return next;
                  })}>{t("optimize.file.reset")}</Button>
                  <Button size="xs" data-autofocus onClick={() => setEditing(null)}>{t("optimize.file.done")}</Button>
                </Group>
              </Stack>
            )}
          </Modal>
        );
      })()}
      <Modal opened={confirming} centered onClose={() => setConfirming(false)} title={t("optimize.apply.title")}
        classNames={{ content: "workbench-modal" }} transitionProps={dialogMotion(reducedMotion)}>
        <Stack gap="sm">
          <List size="sm" spacing={4}>
            {toOgg.length > 0 && toOgg[0]!.target.to === "ogg" && (
              <List.Item>{tn("optimize.apply.toOgg", toOgg.length, { kbps: toOgg[0]!.target.kbps })}</List.Item>
            )}
            {toWav.length > 0 && <List.Item>{tn("optimize.apply.toWav", toWav.length)}</List.Item>}
            {reencode.length > 0 && <List.Item>{tn("optimize.apply.reencode", reencode.length)}</List.Item>}
            {renameCount > 0 && <List.Item>{tn("optimize.apply.renames", renameCount)}</List.Item>}
            {deleting.length > 0 && <List.Item>{tn("optimize.apply.deletes", deleting.length)}</List.Item>}
          </List>
          {toOgg.length + toWav.length > 0 && <Text size="xs" c="dimmed">{t("optimize.apply.removes")}</Text>}
          <Text size="sm" c="orange.3">{t("optimize.apply.warning")}</Text>
          <Group justify="flex-end" gap="xs">
            <Button variant="default" size="xs" data-autofocus onClick={() => setConfirming(false)}>{t("common.cancel")}</Button>
            <Button size="xs" disabled={secondsLeft > 0 || !canApply} onClick={() => { void apply(); }}>
              {secondsLeft > 0 ? t("optimize.apply.countdown", { seconds: secondsLeft }) : t("optimize.apply.confirm")}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </Stack>
  );
}

/** How many of the samples each conversion target would change. */
function convertible(rows: SampleInfo[], lowerFiles: Set<string>) {
  const count = (to: "ogg" | "wav") => rows.filter((row) => {
    const plan = planEncode(row, { ogg: "keep", convert: to === "ogg" ? { to, kbps: 128 } : { to } }, lowerFiles);
    return plan !== null && "to" in plan;
  }).length;
  return { ogg: count("ogg"), wav: count("wav") };
}
