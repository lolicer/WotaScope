import type { Pcm } from "./pcm";

export interface LocalFile {
  id: string;
  name: string;
  size: number;
}

export interface MediaInfo {
  durationUs: number;
  width: number;
  height: number;
  hasAudio: boolean;
}

export type Request =
  | { kind: "open"; source: LocalFile | Blob }
  | { kind: "frame"; timeUs: number }
  | { kind: "step"; timeUs: number; delta: number }
  | { kind: "audio"; startUs: number; endUs: number };

export type Inbound =
  | (Request & { seq: number })
  | { kind: "bytes"; seq: number; data: ArrayBuffer }
  | { kind: "failed"; seq: number; message: string }
  | { kind: "close" };

export type Result = MediaInfo | VideoFrame | Pcm | number | null;

export type Outbound =
  | { kind: "read"; seq: number; offset: number; length: number }
  | { kind: "result"; seq: number; value: Result }
  | { kind: "error"; seq: number; message: string };
