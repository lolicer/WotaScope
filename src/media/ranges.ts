/** Mediabunny coalesces adjacent reads. Split large requests before crossing Tauri IPC. */
export function rangeStream(
  start: number, end: number, read: (offset: number, length: number) => Promise<ArrayBuffer>,
) {
  let offset = start;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const length = Math.min(end - offset, 1024 * 1024);
      const data = await read(offset, length);
      if (data.byteLength !== length) throw new Error("视频文件长度已变更");
      controller.enqueue(new Uint8Array(data));
      offset += length;
      if (offset >= end) controller.close();
    },
  });
}
