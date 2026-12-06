export interface WaveLayout {
  sampleRate: number;
  channels: number;
  frames: number;
  blockAlign: number;
  float: boolean;
  dataStart: number;
  dataLength: number;
  fact: number | undefined;
}

const WAVE_SUBFORMAT_SUFFIX = [0, 0, 16, 0, 128, 0, 0, 170, 0, 56, 155, 113];
const INDEPENDENT_CHUNKS = ["JUNK", "PAD ", "DISP", "id3 ", "ID3 "];

export function readWaveLayout(bytes: Uint8Array): WaveLayout | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset: number) => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (bytes.length < 44 || tag(0) !== "RIFF" || tag(8) !== "WAVE" || view.getUint32(4, true) + 8 !== bytes.length) return null;

  let format: Pick<WaveLayout, "sampleRate" | "channels" | "blockAlign" | "float"> | undefined;
  let data: Pick<WaveLayout, "dataStart" | "dataLength"> | undefined;
  let fact: number | undefined;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const name = tag(offset);
    const length = view.getUint32(offset + 4, true);
    const start = offset + 8;
    offset = start + length + length % 2;
    if (offset > bytes.length) return null;

    if (name === "fmt ") {
      if (format || length < 16) return null;
      let encoding = view.getUint16(start, true);
      const channels = view.getUint16(start + 2, true);
      const sampleRate = view.getUint32(start + 4, true);
      const blockAlign = view.getUint16(start + 12, true);
      const bits = view.getUint16(start + 14, true);
      if (encoding === 0xfffe && length >= 40 && view.getUint16(start + 16, true) >= 22
        && WAVE_SUBFORMAT_SUFFIX.every((byte, i) => bytes[start + 28 + i] === byte)) {
        encoding = view.getUint32(start + 24, true);
      }
      const supported = encoding === 1 && [8, 16, 24, 32].includes(bits)
        || encoding === 3 && [32, 64].includes(bits);
      if (!supported || !channels || !sampleRate || blockAlign !== channels * bits / 8) return null;
      format = { sampleRate, channels, blockAlign, float: encoding === 3 };
    } else if (name === "data") {
      if (data || !format || !length || length % format.blockAlign !== 0) return null;
      data = { dataStart: start, dataLength: length };
    } else if (name === "fact") {
      if (fact !== undefined || length < 4) return null;
      fact = start;
    } else if (!(name === "LIST" && length >= 4 && tag(start) === "INFO") && !INDEPENDENT_CHUNKS.includes(name)) {
      // Loop points, cue markers and other time-dependent metadata need manual editing.
      return null;
    }
  }
  if (offset !== bytes.length || !format || !data) return null;
  return { ...format, ...data, frames: data.dataLength / format.blockAlign, fact };
}

export function trimWave(bytes: Uint8Array, wave: WaveLayout, cutFrame: number): Uint8Array<ArrayBuffer> {
  if (!Number.isSafeInteger(cutFrame) || cutFrame <= 0 || cutFrame >= wave.frames) {
    throw new Error("The WAV trim is outside the audio.");
  }
  const removed = cutFrame * wave.blockAlign;
  const remaining = wave.dataLength - removed;
  const oldTail = wave.dataStart + wave.dataLength + wave.dataLength % 2;
  const newTail = wave.dataStart + remaining + remaining % 2;
  const output = new Uint8Array(newTail + bytes.length - oldTail);
  output.set(bytes.subarray(0, wave.dataStart));
  output.set(bytes.subarray(wave.dataStart + removed, wave.dataStart + wave.dataLength), wave.dataStart);
  output.set(bytes.subarray(oldTail), newTail);

  const view = new DataView(output.buffer);
  view.setUint32(4, output.length - 8, true);
  view.setUint32(wave.dataStart - 4, remaining, true);
  if (wave.fact !== undefined) {
    const fact = wave.fact < wave.dataStart ? wave.fact : wave.fact - oldTail + newTail;
    view.setUint32(fact, wave.frames - cutFrame, true);
  }
  return output;
}
