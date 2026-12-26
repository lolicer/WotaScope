import { describe, expect, it } from "vitest";
import { DisplayCursor } from "./cursor";

function harness(timesUs: number[], origin = 0, frameBytes = 4096) {
  const open = new Set<number>();
  const seeks: number[] = [];
  let nextId = 0;
  async function* samples(start: number) {
    seeks.push(start);
    let i = timesUs.findIndex(t => origin + t / 1e6 > start);
    i = i < 0 ? timesUs.length - 1 : Math.max(i - 1, 0);
    for (; i < timesUs.length; i++) {
      const id = nextId++;
      open.add(id);
      yield {
        index: i,
        timestamp: origin + timesUs[i] / 1e6,
        codedWidth: frameBytes / 4,
        codedHeight: 1,
        close() { expect(open.delete(id)).toBe(true); },
      };
    }
  }
  return { cursor: new DisplayCursor(samples, origin), open, seeks };
}

describe("按显示顺序定位", () => {
  it("FR-01 不按平均帧率累加，跨 100 帧可逆", async () => {
    for (const fps of [24, 30000 / 1001, 30, 60]) {
      const times = Array.from({length: 150}, (_, i) => Math.round(i * 1e6 / fps));
      const { cursor, open } = harness(times, 1.25);
      let t = 0;
      for (let i = 1; i <= 100; i++) {
        t = await cursor.step(t, 1);
        expect(t).toBe(times[i]);
      }
      for (let i = 99; i >= 0; i--) {
        t = await cursor.step(t, -1);
        expect(t).toBe(times[i]);
      }
      await cursor.close();
      expect(open.size).toBe(0);
    }
  });

  it("FR-02 跳转、后退和大尺寸帧回收", async () => {
    const { cursor, open, seeks } = harness(
      Array.from({length: 120}, (_, i) => i * 40000), 0, 33_177_600,
    );
    expect((await cursor.get(2_400_000))?.sample.index).toBe(60);
    expect(await cursor.step(2_400_000, -1)).toBe(2_360_000);
    expect(await cursor.step(2_360_000, 1)).toBe(2_400_000);
    expect(await cursor.step(0, -1)).toBe(0);
    expect(await cursor.step(9_000_000, 1)).toBe(4_760_000);
    expect(open.size).toBeLessThanOrEqual(3);
    expect(seeks.length).toBeGreaterThan(1);
    await cursor.close();
    expect(open.size).toBe(0);
  });

  it("FR-03 VFR 边界按左闭右开选择，兼顾重复时间戳", async () => {
    const { cursor } = harness([0, 33_333, 66_667, 83_333, 83_333, 100_000]);
    expect((await cursor.get(66_666))?.sample.index).toBe(1);
    expect((await cursor.get(66_667))?.sample.index).toBe(2);
    expect(await cursor.step(66_667, 1)).toBe(83_333);
    expect(await cursor.step(83_333, 1)).toBe(83_334);
    expect((await cursor.get(83_334))?.sample.index).toBe(4);
    expect(await cursor.step(83_334, -1)).toBe(83_333);
    expect(await cursor.step(83_334, -3)).toBe(33_333);
    await cursor.close();
  });

  it("FR-04 丢弃过期结果后新定位仍有效", async () => {
    const { cursor, open } = harness([0, 30_000, 60_000, 90_000]);
    let calls = 0;
    expect(await cursor.get(60_000, () => ++calls > 1)).toBeNull();
    expect((await cursor.get(30_000))?.sample.index).toBe(1);
    await cursor.close();
    expect(open.size).toBe(0);
  });

  it("FR-05 单帧不越界，空流明确失败", async () => {
    const { cursor } = harness([0]);
    expect(await cursor.step(0, 10)).toBe(0);
    expect(await cursor.step(0, -10)).toBe(0);
    await cursor.close();
    const empty = new DisplayCursor(async function* () {}, 0);
    await expect(empty.get(0)).rejects.toThrow();
  });
});
