import { expect, it } from "vitest";
import { collectPcm } from "./pcm";

it("保留音视频相对偏移，按样本裁切且关闭所有解码块", async () => {
  let closed = 0;
  async function* blocks() {
    for (const timestamp of [5.002, 5.006]) {
      yield {
        timestamp, numberOfFrames: 3, sampleRate: 1000, numberOfChannels: 2,
        copyTo(out: Float32Array, options: { planeIndex: number; frameOffset: number; frameCount: number }) {
          for (let i = 0; i < options.frameCount; i++) {
            out[i] = 10 * options.planeIndex + options.frameOffset + i + 1;
          }
        },
        close() { closed++; },
      };
    }
  }
  const a = await collectPcm(blocks(), 5, 0, 4000);
  const b = await collectPcm(blocks(), 5, 4000, 8000);
  expect(Array.from(a!.channels[0])).toEqual([0, 0, 1, 2]);
  expect(Array.from(b!.channels[1])).toEqual([13, 0, 11, 12]);
  expect(closed).toBe(4);
});
