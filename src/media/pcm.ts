export interface Pcm {
  startUs: number;
  sampleRate: number;
  channels: Float32Array[];
}

interface Block {
  timestamp: number;
  numberOfFrames: number;
  sampleRate: number;
  numberOfChannels: number;
  copyTo(out: Float32Array, options: {
    format: "f32-planar";
    planeIndex: number;
    frameOffset: number;
    frameCount: number;
  }): void;
  close(): void;
}

/** Clip on the source sample grid. A late onset or missing block remains silent. */
export async function collectPcm(
  blocks: AsyncIterable<Block>, origin: number, startUs: number, endUs: number,
): Promise<Pcm | null> {
  let pcm: Pcm | undefined;
  let copied = false;
  for await (const block of blocks) {
    try {
      const { sampleRate, numberOfChannels } = block;
      const begin = Math.round(startUs * sampleRate / 1e6);
      const length = Math.round(endUs * sampleRate / 1e6) - begin;
      if (!pcm) {
        if (length * numberOfChannels * 4 > 128 * 1024 * 1024) {
          throw new RangeError("音频请求超过单次缓冲上限");
        }
        pcm = {
          startUs, sampleRate,
          channels: Array.from({ length: numberOfChannels }, () => new Float32Array(length)),
        };
      }
      if (sampleRate !== pcm.sampleRate || numberOfChannels !== pcm.channels.length) {
        throw new Error("片段内音频格式变化");
      }
      const offset = Math.round((block.timestamp - origin) * sampleRate) - begin;
      const frameOffset = Math.max(0, -offset);
      const dest = Math.max(0, offset);
      const frameCount = Math.min(block.numberOfFrames - frameOffset, length - dest);
      if (frameCount <= 0) continue;
      for (const [planeIndex, channel] of pcm.channels.entries()) {
        block.copyTo(channel.subarray(dest, dest + frameCount), {
          format: "f32-planar", planeIndex, frameOffset, frameCount,
        });
      }
      copied = true;
    } finally {
      block.close();
    }
  }
  return copied && pcm ? pcm : null;
}
