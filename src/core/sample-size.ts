import type { Beatmap } from "./beatmap";
import { readWaveLayout } from "./sample-wave";
import { isSkinSound, sampleStem } from "./skin-sounds";
import { soundOccurrences } from "./voices";

export interface SampleInfo {
  file: string;
  size: number;
  format: "wav" | "ogg" | "mp3" | "unknown";
  encoding?: "pcm" | "float";
  bits?: number;
  rate?: number;
  channels?: number;
  durationMs?: number;
  /** The 44-byte empty WAV the ranking criteria ask silent samples to use. */
  blank?: true;
  /** A WAV whose audio is all silence. */
  silent?: true;
}

export type SampleHint = "high-bit-depth" | "high-rate";

const CD_RATE = 44100;

export function describeSample(file: string, bytes: Uint8Array): SampleInfo {
  const size = bytes.length;
  if (isBlankWave(bytes)) return { file, size, format: "wav", blank: true, durationMs: 0 };
  const wave = readWaveLayout(bytes);
  if (wave) {
    const data = bytes.subarray(wave.dataStart, wave.dataStart + wave.dataLength);
    // 8-bit PCM is unsigned, so its silence is 128; every other encoding is silent at zero bytes.
    const quiet = wave.blockAlign / wave.channels === 1 && !wave.float ? 128 : 0;
    return {
      file, size, format: "wav", encoding: wave.float ? "float" : "pcm", bits: wave.blockAlign * 8 / wave.channels,
      rate: wave.sampleRate, channels: wave.channels, durationMs: wave.frames / wave.sampleRate * 1000,
      ...(data.every((byte) => byte === quiet) && { silent: true as const }),
    };
  }
  const ogg = readVorbis(bytes);
  if (ogg) return { file, size, format: "ogg", ...ogg };
  if (/\.mp3$/i.test(file) && isMp3(bytes)) return { file, size, format: "mp3" };
  return { file, size, format: "unknown" };
}

function isBlankWave(bytes: Uint8Array) {
  const text = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
  return bytes.length === 44 && text(0) === "RIFF" && text(8) === "WAVE" && text(36) === "data"
    && new DataView(bytes.buffer, bytes.byteOffset, 44).getUint32(40, true) === 0;
}

// An ID3 tag, or straight into an MPEG audio frame's sync bits.
const isMp3 = (bytes: Uint8Array) => (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33)
  || (bytes[0] === 0xff && (bytes[1]! & 0xe0) === 0xe0);

// The Vorbis identification header sits in the first Ogg page; the last page's granule
// position counts the decoded frames.
function readVorbis(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const isPage = (at: number) => at + 27 <= bytes.length
    && bytes[at] === 0x4f && bytes[at + 1] === 0x67 && bytes[at + 2] === 0x67 && bytes[at + 3] === 0x53;
  if (!isPage(0)) return null;
  const packet = 27 + bytes[26]!;
  if (packet + 16 > bytes.length || bytes[packet] !== 1
    || String.fromCharCode(...bytes.subarray(packet + 1, packet + 7)) !== "vorbis") return null;
  const channels = bytes[packet + 11]!;
  const rate = view.getUint32(packet + 12, true);
  if (!channels || !rate) return null;
  let last = bytes.length - 27;
  while (last > 0 && !isPage(last)) last--;
  const frames = Number(view.getBigInt64(last + 6, true));
  return { rate, channels, ...(frames > 0 && { durationMs: frames / rate * 1000 }) };
}

/** Suggestions only; Ogg detail is left alone because changing it means another lossy encode. */
export function sampleHints(bytes: Uint8Array): SampleHint[] {
  const wave = readWaveLayout(bytes);
  if (!wave) return [];
  const hints: SampleHint[] = [];
  if (wave.float || wave.blockAlign / wave.channels > 2) hints.push("high-bit-depth");
  if (wave.sampleRate > CD_RATE) hints.push("high-rate");
  return hints;
}

/** True when a chart names the sample or osu! can play it as a beatmap skin sound. */
export function isSampleUsed(file: string, used: Set<string>): boolean {
  return used.has(sampleStem(file)) || isSkinSound(file);
}

/** Lowercase sample names any difficulty plays or storyboards, without extensions. */
export function usedSampleStems(maps: Beatmap[]): Set<string> {
  return new Set(maps.flatMap((map) => soundOccurrences(map).map(({ name }) => name)));
}

export function sizeSummary(rows: { file: string; size: number }[], used: Set<string>) {
  let total = 0;
  let unused = 0;
  let unusedCount = 0;
  for (const { file, size } of rows) {
    total += size;
    if (!isSampleUsed(file, used)) {
      unused += size;
      unusedCount++;
    }
  }
  return { count: rows.length, total, used: total - unused, unused, unusedCount };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KiB", "MiB", "GiB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}
