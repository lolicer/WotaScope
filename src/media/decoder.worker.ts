import {
  MATROSKA, MP4, QTFF, AudioSampleSink, BlobSource, CustomSource, Input, IsobmffInputFormat, VideoSampleSink,
  type VideoSample,
} from "mediabunny";
import { DisplayCursor } from "./cursor";
import { collectPcm } from "./pcm";
import { rangeStream } from "./ranges";
import type { Inbound, LocalFile, MediaInfo, Outbound, Request, Result } from "./protocol";

const worker = self as unknown as {
  postMessage(message: Outbound, transfer: Transferable[]): void;
  onmessage(event: MessageEvent<Inbound>): void;
  close(): void;
};
let closed = false;
let nextRead = 0;
const reads = new Map<number, {
  resolve(buffer: ArrayBuffer): void;
  reject(error: Error): void;
}>();

function read(offset: number, length: number) {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    if (closed) return reject(new Error("媒体已关闭"));
    const seq = ++nextRead;
    reads.set(seq, { resolve, reject });
    worker.postMessage({ kind: "read", seq, offset, length }, []);
  });
}

let input: Input;
let cursor: DisplayCursor<VideoSample>;
let audio: AudioSampleSink | undefined;
let origin: number;
let durationUs: number;

async function open(file: LocalFile | Blob): Promise<MediaInfo> {
  if (!self.isSecureContext || typeof VideoDecoder === "undefined") {
    throw new Error("WebView2 无法使用 WebCodecs");
  }
  const maxCacheSize = 8 * 1024 * 1024;
  const source = file instanceof Blob ? new BlobSource(file, { maxCacheSize }) : new CustomSource({
    getSize: () => file.size,
    read: (start, end) => rangeStream(start, end, read),
    prefetchProfile: "fileSystem",
    maxCacheSize,
  });
  input = new Input({ source, formats: [MP4, QTFF, MATROSKA] });
  const video = await input.getPrimaryVideoTrack();
  // canDecode checks the actual codec configuration through VideoDecoder.isConfigSupported.
  if (!video || !await video.canDecode()) throw new Error("没有支持的视频轨道");
  origin = await video.getFirstTimestamp();
  // MP4/MOV can expose a composition offset in the metadata duration. Use the
  // last packet in the sample table for an exact end, even with B-frames.
  const end = await input.getFormat() instanceof IsobmffInputFormat
    ? await video.computeDuration()
    : await video.getDurationFromMetadata() ?? await video.computeDuration();
  durationUs = Math.max(1, Math.round((end - origin) * 1e6));
  if (!Number.isSafeInteger(durationUs)) throw new Error("无效的视频时长");
  const sink = new VideoSampleSink(video);
  cursor = new DisplayCursor(start => sink.samples(start), origin);
  const first = await cursor.get(0);
  if (!first) throw new Error("无法读取首帧");
  try {
    const track = await input.getPrimaryAudioTrack();
    if (track && await track.canDecode()) audio = new AudioSampleSink(track);
  } catch (error) {
    // A damaged or unsupported audio track must not prevent visual comparison.
    console.warn("无法使用音轨", error);
  }
  return {
    durationUs, width: first.sample.displayWidth, height: first.sample.displayHeight,
    hasAudio: !!audio,
  };
}

function exportFrame(sample: VideoSample, ptsUs: number) {
  // The demuxer's rotation and flip are metadata, not baked into toVideoFrame().
  const raw = sample.toVideoFrame();
  try {
    const options = { timestamp: ptsUs, rotation: sample.rotation, flip: sample.flip };
    return new VideoFrame(raw, options);
  } finally {
    raw.close();
  }
}

let latestFrame = 0;
async function execute(req: Request & { seq: number }): Promise<Result> {
  switch (req.kind) {
    case "open":
      return open(req.source);
    case "step":
      return cursor.step(req.timeUs, req.delta);
    case "frame": {
      const frame = await cursor.get(req.timeUs, () => closed || latestFrame !== req.seq);
      return frame && exportFrame(frame.sample, frame.ptsUs);
    }
    case "audio": {
      const start = Math.max(0, Math.round(req.startUs));
      const end = Math.min(durationUs, Math.round(req.endUs));
      if (!audio || !(end > start)) return null;
      // Independent iterators allow the playback scheduler and BPM analysis to run concurrently.
      const blocks = audio.samples(origin + start / 1e6, origin + end / 1e6);
      return collectPcm(blocks, origin, start, end);
    }
  }
}

async function respond(request: Request & { seq: number }) {
  if (closed) return;
  const { seq } = request;
  try {
    const value = await execute(request);
    if (closed) {
      if (value instanceof VideoFrame) value.close();
      return;
    }
    const transfer: Transferable[] = [];
    if (value instanceof VideoFrame) transfer.push(value);
    else if (value && typeof value === "object" && "channels" in value) {
      transfer.push(...value.channels.map(channel => channel.buffer));
    }
    worker.postMessage({ kind: "result", seq, value }, transfer);
  } catch (error) {
    if (!closed) worker.postMessage({ kind: "error", seq, message: String(error) }, []);
  }
}

let sequence = Promise.resolve();
worker.onmessage = ({ data }) => {
  if (data.kind === "close") {
    closed = true;
    input?.dispose();
    void cursor?.close();
    reads.forEach(request => request.reject(new Error("媒体已关闭")));
    reads.clear();
    worker.close();
  } else if (data.kind === "bytes" || data.kind === "failed") {
    const request = reads.get(data.seq);
    reads.delete(data.seq);
    if (data.kind === "bytes") request?.resolve(data.data);
    else request?.reject(new Error(data.message));
  } else if (data.kind === "audio") {
    void respond(data);
  } else {
    // Only one iterator consumer at a time. Obsolete seeks do no decoding.
    if (data.kind === "frame") latestFrame = data.seq;
    sequence = sequence.then(() => respond(data));
  }
};
