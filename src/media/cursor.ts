/** VideoSampleSink exposes samples in presentation order and seeks back to verified key packets. */
interface Sample {
  timestamp: number;
  codedWidth: number;
  codedHeight: number;
  close(): void;
}

interface Entry<T> {
  sample: T;
  ptsUs: number;
  bytes: number;
}

const MAX_FRAMES = 10;
const MAX_BYTES = 24 * 1024 * 1024;
const SEEK_THRESHOLD_US = 400_000;
const REVERSE_WINDOW_US = 160_000;

/** A lazily populated, contiguous presentation index. The stream owns the decode-order index. */
export class DisplayCursor<T extends Sample> {
  private stream?: AsyncGenerator<T, void, unknown>;
  private readonly frames: Entry<T>[] = [];
  private bytes = 0;
  private ended = false;

  constructor(
    private readonly samples: (start: number) => AsyncGenerator<T, void, unknown>,
    private readonly origin: number,
  ) {}

  private dropOldest() {
    const frame = this.frames.shift()!;
    this.bytes -= frame.bytes;
    frame.sample.close();
  }

  async close() {
    while (this.frames.length) this.dropOldest();
    const stream = this.stream;
    this.stream = undefined;
    this.ended = false;
    await stream?.return();
  }

  private get last() {
    return this.frames[this.frames.length - 1] as Entry<T> | undefined;
  }

  private append(sample: T) {
    // Reserve consecutive microseconds for ties. Never accumulate rounded frame durations.
    const ptsUs = Math.max(
      Math.round((sample.timestamp - this.origin) * 1e6),
      (this.last?.ptsUs ?? -1) + 1,
    );
    const bytes = sample.codedWidth * sample.codedHeight * 4;
    this.frames.push({ sample, ptsUs, bytes });
    this.bytes += bytes;
    // Two samples are needed even at 4K: the current picture and the next interval boundary.
    while (this.frames.length > 2 && (this.frames.length > MAX_FRAMES || this.bytes > MAX_BYTES)) {
      this.dropOldest();
    }
  }

  /** The returned entry is borrowed until the next cursor operation. */
  async get(timeUs: number, stale: () => boolean = () => false): Promise<Entry<T> | null> {
    if (!Number.isFinite(timeUs)) throw new RangeError("无效的视频时间");
    const target = Math.max(0, Math.round(timeUs));
    if (stale()) return null;
    if (!this.stream || target < this.frames[0]?.ptsUs ||
      (!this.ended && this.last && target - this.last.ptsUs > SEEK_THRESHOLD_US)) {
      await this.close();
      // Keep a few frames behind the seek target for the next reverse step.
      this.stream = this.samples(this.origin + Math.max(0, target - REVERSE_WINDOW_US) / 1e6);
    }

    // Only a later output PTS (or true EOS) proves the target interval. A later
    // input PTS does not suffice, especially with B-frames and variable frame rates.
    while (!this.ended && (!this.last || this.last.ptsUs <= target)) {
      const result = await this.stream.next();
      if (result.done) this.ended = true;
      else this.append(result.value);
      if (stale()) return null;
    }
    if (!this.last) throw new Error("没有可解码的视频帧");
    for (let i = this.frames.length - 1; i > 0; i--) {
      if (this.frames[i].ptsUs <= target) return this.frames[i];
    }
    return this.frames[0];
  }

  async step(timeUs: number, delta: number) {
    if (!Number.isSafeInteger(delta)) throw new RangeError("无效的步长");
    let current = (await this.get(timeUs))!;
    for (let i = 0; i < Math.abs(delta); i++) {
      if (delta < 0) {
        if (current.ptsUs === 0) break;
        const previous = (await this.get(current.ptsUs - 1))!;
        if (previous.ptsUs >= current.ptsUs) break;
        current = previous;
      } else {
        const next = this.frames[this.frames.indexOf(current) + 1];
        if (!next) break;
        current = (await this.get(next.ptsUs))!;
      }
    }
    return current.ptsUs;
  }
}
