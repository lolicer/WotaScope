import { expect, it } from "vitest";
import { rangeStream } from "./ranges";

it("IO-02 读取超过 4 GiB 偏移，单次不超过 1 MiB", async () => {
  const start = 2 ** 32 + 42;
  const reads: number[][] = [];
  const stream = rangeStream(start, start + 2 ** 20 + 2, async (offset, length) => {
    reads.push([offset, length]);
    return new ArrayBuffer(length);
  });
  const reader = stream.getReader();
  while (!(await reader.read()).done) { /* drain */ }
  expect(reads).toEqual([[start, 2 ** 20], [start + 2 ** 20, 2]]);
});

it("IO-04 短读不能作为有效数据提交", async () => {
  const stream = rangeStream(0, 8, async () => new ArrayBuffer(7));
  await expect(stream.getReader().read()).rejects.toThrow();
});
