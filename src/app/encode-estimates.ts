import { useEffect, useRef, useState } from "react";
import { type EncodePlan, wavSize } from "../core/optimize-plan";
import { type Pcm, wavePcm } from "../core/sample-pcm";
import type { SampleInfo } from "../core/sample-size";
import { readWaveLayout } from "../core/sample-wave";
import { decodeVorbis, encodeVorbis, inTauri, readMapsetMedia } from "./backend";

export type Estimate = { size: number } | { error: string };
export type Target = Exclude<EncodePlan, { skip: unknown }>;

// Longer than any hitsound; the desktop app refuses longer samples.
const MAX_SECONDS = 180;
// The browser decoder resamples MP3 to the context's rate; 44.1 kHz suits hitsounds.
const MP3_RATE = 44100;

async function decodeMp3(bytes: ArrayBuffer): Promise<Pcm> {
  const audio = await new OfflineAudioContext(1, 1, MP3_RATE).decodeAudioData(bytes);
  return { sampleRate: audio.sampleRate, channels: Array.from({ length: Math.min(audio.numberOfChannels, 2) }, (_, i) => audio.getChannelData(i)) };
}

async function readPcm(dir: string, info: SampleInfo): Promise<Pcm> {
  return pcmFromBytes(info, await readMapsetMedia(dir, info.file));
}

/** Decodes a sample's bytes, whatever its format. */
export async function pcmFromBytes(info: SampleInfo, bytes: ArrayBuffer): Promise<Pcm> {
  // Decoders may detach the buffer, so they get a copy and the caller keeps the original.
  if (info.format === "mp3") return decodeMp3(bytes.slice(0));
  if (info.format === "ogg") return decodeVorbis(bytes.slice(0), MAX_SECONDS);
  const view = new Uint8Array(bytes);
  const wave = readWaveLayout(view);
  if (!wave) throw new Error("Unsupported WAV layout.");
  return wavePcm(view, wave);
}

async function estimateSize(dir: string, info: SampleInfo, target: Target): Promise<number> {
  if (target.to === "wav") {
    // A 16-bit WAV's size follows from the length, so only an MP3 has to be decoded first.
    const known = wavSize(info);
    if (known !== undefined) return known;
    const pcm = await readPcm(dir, info);
    return 44 + pcm.channels[0]!.length * pcm.channels.length * 2;
  }
  return (await encodeVorbis(await readPcm(dir, info), target.kbps)).byteLength;
}

/** Ogg output needs the desktop encoder; WAV sizes can be worked out anywhere. */
export const canEstimate = (target: Target) => target.to === "wav" || inTauri;

const keyOf = (file: string, target: Target) => `${target.to === "ogg" ? target.kbps : "wav"}\0${file}`;

/**
 * Measures each planned sample's new size; nothing is written. Results are kept per file and
 * target until the samples are scanned again.
 */
export function useEncodeEstimates<Row extends SampleInfo>(dir: string, rows: Row[] | null, plans: Map<string, EncodePlan | null>, active: boolean) {
  const cache = useRef<{ rows: Row[] | null; results: Map<string, Estimate> }>({ rows: null, results: new Map() });
  if (cache.current.rows !== rows) cache.current = { rows, results: new Map() };
  const results = cache.current.results;
  const [, setVersion] = useState(0);

  useEffect(() => {
    if (!active || !rows) return;
    const jobs = rows.flatMap((row) => {
      const plan = plans.get(row.file);
      return plan && "to" in plan && canEstimate(plan) && !results.has(keyOf(row.file, plan)) ? [{ row, target: plan }] : [];
    });
    if (!jobs.length) return;
    let current = true;
    // Wait for the settings to settle, such as while typing a custom bitrate.
    const timer = setTimeout(() => {
      let next = 0;
      // Encoding is heavy, so two at a time keeps the window responsive.
      for (let worker = 0; worker < Math.min(2, jobs.length); worker++) {
        void (async () => {
          while (current && next < jobs.length) {
            const { row, target } = jobs[next++]!;
            let result: Estimate;
            try {
              result = { size: await estimateSize(dir, row, target) };
            } catch (error) {
              result = { error: error instanceof Error ? error.message : String(error) };
            }
            if (!current) return;
            results.set(keyOf(row.file, target), result);
            setVersion((version) => version + 1);
          }
        })();
      }
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [active, dir, plans, results, rows]);

  return (file: string, target: Target) => results.get(keyOf(file, target));
}
