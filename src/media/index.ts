import { invoke } from "@tauri-apps/api/core";
import type { Inbound, LocalFile, MediaInfo, Outbound, Request, Result } from "./protocol";
import type { Pcm } from "./pcm";

export type { Pcm, LocalFile };

export interface Media extends MediaInfo {
  /** Caller owns the returned frame. Superseded requests resolve to null. */
  frameAt(timeUs: number): Promise<VideoFrame | null>;
  step(timeUs: number, delta: number): Promise<number>;
  audio(startUs: number, endUs: number): Promise<Pcm | null>;
  /** Releases decoder resources. The owner of LocalFile also releases its Rust handle. */
  close(): void;
}

/** Blob input uses the same browser decoding path for local integration tests. */
export async function openMedia(source: LocalFile | Blob, signal?: AbortSignal): Promise<Media> {
  signal?.throwIfAborted();
  const worker = new Worker(new URL("./decoder.worker.ts", import.meta.url), { type: "module" });
  const pending = new Map<number, {
    resolve(result: Result): void;
    reject(error: Error): void;
  }>();
  let closed = false;
  let seq = 0;
  let latestFrame = 0;

  function send(message: Inbound, transfer: Transferable[] = []) {
    if (!closed) worker.postMessage(message, transfer);
  }

  function request<T extends Result>(message: Request) {
    return new Promise<Result>((resolve, reject) => {
      if (closed) return reject(new DOMException("媒体已关闭", "AbortError"));
      const id = ++seq;
      if (message.kind === "frame") {
        pending.get(latestFrame)?.resolve(null);
        pending.delete(latestFrame);
        latestFrame = id;
      }
      pending.set(id, { resolve, reject });
      send({ ...message, seq: id });
    }) as Promise<T>;
  }

  function close(error: Error = new DOMException("媒体已关闭", "AbortError")) {
    if (closed) return;
    signal?.removeEventListener("abort", abort);
    send({ kind: "close" });
    closed = true;
    pending.forEach(job => job.reject(error));
    pending.clear();
  }
  const abort = () => close();
  signal?.addEventListener("abort", abort, { once: true });
  worker.onerror = event => {
    close(new Error(event.message || "视频解码器异常"));
    worker.terminate();
  };
  worker.onmessageerror = () => close(new Error("视频消息传输失败"));
  worker.onmessage = async ({ data }: MessageEvent<Outbound>) => {
    const { seq } = data;
    if (data.kind === "read") {
      if (closed || source instanceof Blob) return;
      const { offset, length } = data;
      try {
        const buffer = await invoke<ArrayBuffer>("read_range", { id: source.id, offset, length });
        send({ kind: "bytes", seq, data: buffer }, [buffer]);
      } catch (error) {
        send({ kind: "failed", seq, message: String(error) });
      }
      return;
    }
    const job = pending.get(seq);
    pending.delete(seq);
    if (data.kind === "error") job?.reject(new Error(data.message));
    else if (job) job.resolve(data.value);
    else if (data.value instanceof VideoFrame) data.value.close();
  };

  try {
    const metadata = await request<MediaInfo>({ kind: "open", source });
    return {
      ...metadata,
      frameAt: timeUs => request({ kind: "frame", timeUs }),
      step: (timeUs, delta) => request({ kind: "step", timeUs, delta }),
      audio: (startUs, endUs) => request({ kind: "audio", startUs, endUs }),
      close,
    };
  } catch (error) {
    close();
    throw error;
  }
}
