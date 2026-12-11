// v9f candidate queue — auto-captured screenshots live locally until the user
// explicitly approves the upload. candidates never sit in the workspace folder,
// are never synced anywhere, and unreviewed ones are cleaned up after 24h.
// discard means zero trace — nothing is uploaded, no metadata is created server-side.

import * as fs from "node:fs";
import * as path from "node:path";

export type Candidate = {
  id: string;
  file: string; // absolute path inside the private candidate dir
  trigger: string;
  scope: "window" | "fullscreen";
  visualHash: string;
  width: number;
  height: number;
  capturedAt: string;
  pairedCandidateId?: string; // before/after pairing within the local queue
};

const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export class CandidateQueue {
  private dir: string;
  private indexFile: string;

  constructor(storageDir: string) {
    this.dir = path.join(storageDir, "candidates");
    fs.mkdirSync(this.dir, { recursive: true });
    this.indexFile = path.join(this.dir, "index.json");
  }

  private loadIndex(): Candidate[] {
    try {
      return JSON.parse(fs.readFileSync(this.indexFile, "utf8"));
    } catch {
      return [];
    }
  }

  private saveIndex(items: Candidate[]) {
    fs.writeFileSync(this.indexFile, JSON.stringify(items));
  }

  list(): Candidate[] {
    const items = this.loadIndex();
    // drop entries whose file vanished
    const alive = items.filter((c) => fs.existsSync(c.file));
    if (alive.length !== items.length) this.saveIndex(alive);
    return alive;
  }

  add(capture: { base64: string; width: number; height: number; visualHash: string; scope: "window" | "fullscreen" }, trigger: string, pairedCandidateId?: string): Candidate {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const file = path.join(this.dir, `${id}.png`);
    fs.writeFileSync(file, Buffer.from(capture.base64, "base64"));
    const cand: Candidate = {
      id,
      file,
      trigger,
      scope: capture.scope,
      visualHash: capture.visualHash,
      width: capture.width,
      height: capture.height,
      capturedAt: new Date().toISOString(),
      pairedCandidateId,
    };
    const items = this.loadIndex();
    items.push(cand);
    this.saveIndex(items);
    return cand;
  }

  /** read the image for upload — caller must discard() afterwards either way. */
  read(id: string): { base64: string; candidate: Candidate } | null {
    const cand = this.list().find((c) => c.id === id);
    if (!cand) return null;
    try {
      return { base64: fs.readFileSync(cand.file).toString("base64"), candidate: cand };
    } catch {
      return null;
    }
  }

  /** remove candidate + file — approved (post-upload) or discarded, same cleanup. */
  discard(id: string) {
    const items = this.loadIndex().filter((c) => c.id !== id);
    this.saveIndex(items);
    const file = path.join(this.dir, `${id}.png`);
    fs.rmSync(file, { force: true });
  }

  /** unreviewed candidates older than 24h are cleaned up — privacy by default. */
  sweep(): number {
    const now = Date.now();
    const items = this.loadIndex();
    const stale = items.filter((c) => now - new Date(c.capturedAt).getTime() > MAX_AGE_MS);
    for (const c of stale) {
      fs.rmSync(c.file, { force: true });
    }
    if (stale.length > 0) {
      this.saveIndex(items.filter((c) => !stale.includes(c)));
    }
    return stale.length;
  }

  count(): number {
    return this.list().length;
  }
}
