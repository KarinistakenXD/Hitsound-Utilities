import { Accordion, Badge, Button, Checkbox, Group, Modal, ScrollArea, Stack, Text } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import { DELAY_TARGET_MS } from "../core/sample-delay";
import { readMapsetMedia } from "./backend";
import { MapsetFileLink } from "./MapsetFileLink";
import { useIsland } from "./island-state";
import { useLanguage } from "./language";
import { useReducedMotion } from "./motion";
import { inspectSample } from "./sample-audio";
import { dialogMotion } from "./theme";

const CONFIRM_SECONDS = 3;

interface ScanResult {
  warnings: { file: string; ms: number; cutFrame: number | null; cutMs: number; needsListening: boolean }[];
  unread: number;
}

export interface SampleCut {
  file: string;
  cutFrame: number;
}

export interface SampleDelayResolution {
  resolved: string[];
  failed: { file: string; message: string }[];
}

export type ResolveSampleDelays = (cuts: SampleCut[]) => Promise<SampleDelayResolution>;

export function SampleDelay({ dir, files, active, busy, readMedia, onResolve }: {
  dir?: string;
  files: string[];
  active: boolean;
  busy: boolean;
  readMedia?: (name: string) => Promise<ArrayBuffer>;
  onResolve?: ResolveSampleDelays;
}) {
  const reducedMotion = useReducedMotion();
  const { t, tn } = useLanguage();
  const { flash } = useIsland();
  const confirmLabel = t("detection.sampleDelay.confirm");
  const [result, setResult] = useState<ScanResult | null>(null);
  const [selected, setSelected] = useState(() => new Set<string>());
  const [confirmation, setConfirmation] = useState<{ files: string[]; readyAt: number | null } | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(CONFIRM_SECONDS);
  const [resolving, setResolving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<SampleDelayResolution | null>(null);
  const completed = useRef<string[] | undefined>(undefined);
  const readyAt = confirmation?.readyAt ?? null;
  const eligible = onResolve ? result?.warnings.filter(({ cutFrame }) => cutFrame) ?? [] : [];
  const failures = new Map<string, string>(outcome?.failed.map(({ file, message }) => [file, message]));
  const summary = outcome && [
    outcome.resolved.length ? t("detection.sampleDelay.resolved", { count: outcome.resolved.length }) : "",
    outcome.failed.length ? t("detection.sampleDelay.notResolved", { count: outcome.failed.length }) : "",
  ].filter(Boolean).join(" ");

  useEffect(() => {
    if (readyAt === null) return;
    const interval = window.setInterval(() => {
      const remaining = Math.max(0, Math.ceil((readyAt - performance.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining === 0) window.clearInterval(interval);
    }, 100);
    return () => window.clearInterval(interval);
  }, [readyAt]);

  useEffect(() => {
    if (!active || completed.current === files) return;
    const read = readMedia ?? (dir ? (name: string) => readMapsetMedia(dir, name) : null);
    if (!read) return;
    let current = true;
    setResult(null);
    setSelected(new Set());
    setConfirmation(null);
    setOutcome(null);

    const scan = async () => {
      const warnings: ScanResult["warnings"] = [];
      let unread = 0;
      let next = 0;
      const decoders = new Map<number, OfflineAudioContext>();
      // Read a few files at once so a large mapset cannot queue every decode at startup.
      await Promise.all(Array.from({ length: Math.min(files.length, 4) }, async () => {
        while (current && next < files.length) {
          const file = files[next++]!;
          try {
            const bytes = await read(file);
            if (!current) return;
            const { delay, format, sampleRate } = await inspectSample(file, bytes, decoders);
            if (delay && delay.onsetMs > DELAY_TARGET_MS) {
              const cutFrame = format && delay.cutFrame;
              warnings.push({ file, ms: delay.onsetMs, cutFrame, cutMs: (cutFrame ?? 0) * 1000 / sampleRate,
                needsListening: Boolean(cutFrame && delay.needsListening) });
            }
          } catch {
            unread++;
          }
        }
      }));
      if (current) {
        warnings.sort((a, b) => b.ms - a.ms || a.file.localeCompare(b.file));
        completed.current = files;
        setResult({ warnings, unread });
      }
    };

    void scan();
    return () => { current = false; };
  }, [active, dir, files, readMedia]);

  function selectFile(file: string, checked: boolean) {
    setSelected((previous) => {
      const next = new Set(previous);
      if (checked) next.add(file);
      else next.delete(file);
      return next;
    });
  }

  function openConfirmation() {
    const files = eligible.map(({ file }) => file).filter((file) => selected.has(file));
    if (!files.length || busy) return;
    setError(null);
    setSecondsLeft(CONFIRM_SECONDS);
    setConfirmation({ files, readyAt: performance.now() + CONFIRM_SECONDS * 1000 });
  }

  function closeConfirmation() {
    setConfirmation((current) => current && { ...current, readyAt: null });
  }

  async function confirmResolution() {
    if (!confirmation || readyAt === null || performance.now() < readyAt || !onResolve || busy || resolving) return;
    setResolving(true);
    setError(null);
    try {
      const resolution = await onResolve(eligible.flatMap(({ file, cutFrame }) =>
        cutFrame && confirmation.files.includes(file) ? { file, cutFrame } : []));
      const resolved = new Set(resolution.resolved);
      setOutcome(resolution);
      if (resolution.resolved.length) flash({ label: tn("island.delayFixed", resolution.resolved.length) });
      setSelected(new Set(resolution.failed.map(({ file }) => file)));
      setResult((previous) => previous && { ...previous, warnings: previous.warnings.filter(({ file }) => !resolved.has(file)) });
      closeConfirmation();
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setResolving(false);
    }
  }

  return (
    <>
      <Modal opened={readyAt !== null} onClose={closeConfirmation} title={t("detection.sampleDelay.resolveTitle")} centered size="sm"
        classNames={{ content: "workbench-modal" }} transitionProps={dialogMotion(reducedMotion)}
        styles={{ title: { fontWeight: 600 } }}
        closeOnEscape={!resolving} closeOnClickOutside={!resolving}
        closeButtonProps={{ disabled: resolving, "aria-label": t("detection.sampleDelay.cancelLabel") }}>
        <Stack gap="sm">
          {confirmation && (confirmation.files.length === 1 ? (
            <Text size="sm" style={{ overflowWrap: "anywhere" }}>
              {/* The file name stays bold wherever the language puts it in the sentence. */}
              {t("detection.sampleDelay.trimOne", { file: "\u0000" }).split("\u0000").map((part, index) =>
                index ? <span key={index}><strong>{confirmation.files[0]}</strong>{part}</span> : part)}
            </Text>
          ) : (
            <Stack gap={4}>
              <Text size="sm">{t("detection.sampleDelay.trimMany", { count: confirmation.files.length })}</Text>
              <ScrollArea.Autosize mah={140} type="auto" scrollbars="y">
                <ul aria-label={t("detection.sampleDelay.listLabel")} style={{ margin: 0, paddingInlineStart: 20 }}>
                  {confirmation.files.map((file) => <Text key={file} component="li" size="sm" style={{ overflowWrap: "anywhere" }}>{file}</Text>)}
                </ul>
              </ScrollArea.Autosize>
            </Stack>
          ))}
          {confirmation?.files.some((file) => /\.ogg$/i.test(file)) &&
            <Text size="sm">{t("detection.sampleDelay.oggNote")}</Text>}
          <Text size="sm" c="orange.2">{t("detection.sampleDelay.backupWarning")}</Text>
          {error && <Text size="sm" c="red.3" role="alert">{error}</Text>}
          <Group justify="flex-end" gap="xs">
            <Button variant="default" size="xs" data-autofocus disabled={resolving} onClick={closeConfirmation}>{t("common.cancel")}</Button>
            <Button size="xs" aria-label={confirmLabel} loading={resolving} disabled={busy || secondsLeft > 0} onClick={confirmResolution}>
              {secondsLeft > 0 ? t("detection.sampleDelay.countdown", { seconds: secondsLeft }) : confirmLabel}
            </Button>
          </Group>
        </Stack>
      </Modal>
      <Accordion variant="separated" defaultValue="delay">
        <Accordion.Item value="delay" className="workbench-check">
          <Accordion.Control>
            <Group justify="space-between" gap="xs">
              <Text size="sm" fw={600}>{t("detection.sampleDelay.title")}</Text>
              <Badge variant="light" color={result?.warnings.length ? "orange" : "gray"}>
                {result ? tn("detection.sampleDelay.count", result.warnings.length) : t("detection.sampleDelay.checking")}
              </Badge>
            </Group>
          </Accordion.Control>
          <Accordion.Panel>
            <Stack gap={6}>
              {!result ? <Text size="sm" c="dimmed" role="status">{t("detection.sampleDelay.scanning")}</Text> : (
                <>
                  {result.warnings.length > 0 ? (
                    <>
                      {eligible.length > 0 && (
                        <Group justify="space-between" gap={6} role="group" aria-label={t("detection.sampleDelay.selection")}>
                          <Group gap={3}>
                            <Button size="compact-xs" variant="subtle" disabled={busy || selected.size === eligible.length}
                              onClick={() => setSelected(new Set(eligible.map(({ file }) => file)))}>{t("common.selectAll")}</Button>
                            <Button size="compact-xs" variant="subtle" disabled={busy || selected.size === 0}
                              onClick={() => setSelected(new Set())}>{t("common.deselectAll")}</Button>
                          </Group>
                          <Button size="xs" variant="light" disabled={busy || selected.size === 0} onClick={openConfirmation}>
                            {selected.size > 0 ? t("detection.sampleDelay.resolveCount", { count: selected.size }) : t("detection.sampleDelay.resolve")}
                          </Button>
                        </Group>
                      )}
                      <ScrollArea.Autosize mah={180} type="auto">
                        <Stack gap={4} pr="xs">
                          {result.warnings.map(({ file, ms, cutFrame, cutMs, needsListening }) => (
                            <Stack key={file} className="delay-warning" data-listen={needsListening || undefined} gap={3}>
                              <Group justify="space-between" gap={4}>
                                <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
                                  {onResolve && cutFrame && <Checkbox size="xs" checked={selected.has(file)} disabled={busy}
                                    aria-label={t("detection.sampleDelay.select", { file })} onChange={(event) => selectFile(file, event.currentTarget.checked)} />}
                                  {dir ? <MapsetFileLink dir={dir} file={file} /> : <Text size="sm">{file}</Text>}
                                </Group>
                                <Text size="sm" c="orange.3">{t("detection.sampleDelay.warning", { delay: ms.toFixed(2) })}</Text>
                              </Group>
                              {needsListening && <Text size="xs" c="yellow.3">
                                {t("detection.sampleDelay.cutStart", { cut: cutMs.toFixed(2) })} {t("detection.sampleDelay.listenFirst")}
                              </Text>}
                              {failures.has(file) && <Text size="xs" c="red.3" style={{ overflowWrap: "anywhere" }}>{failures.get(file)}</Text>}
                            </Stack>
                          ))}
                        </Stack>
                      </ScrollArea.Autosize>
                      <Text size="xs" c="dimmed">{t("detection.sampleDelay.mayBeWrong")}</Text>
                    </>
                  ) : (
                    <Text size="sm" c="dimmed">
                      {files.length === 0 ? t("detection.sampleDelay.noSamples") :
                        result.unread === files.length ? t("detection.sampleDelay.noneChecked") : t("detection.sampleDelay.none")}
                    </Text>
                  )}
                  {!!result.unread && <Text size="xs" c="dimmed">{t("detection.sampleDelay.unread", { count: result.unread })}</Text>}
                  {summary && <Text size="xs" c="dimmed" role="status">{summary}</Text>}
                </>
              )}
            </Stack>
          </Accordion.Panel>
        </Accordion.Item>
      </Accordion>
    </>
  );
}
