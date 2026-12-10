/**
 * X (Twitter) intent URL builder.
 * Pure function, no network calls.
 *
 * Docs notes:
 * - Intent supports only: text, url, hashtags, via, in_reply_to
 * - Images cannot be attached via intent
 * - Schedule date/time cannot be prefilled
 * - Links count as 23 chars regardless of length
 */

export interface IntentOptions {
  text: string;
  url?: string;
  hashtags?: string[];
  via?: string;
  inReplyTo?: string;
}

const X_INTENT_BASE = "https://x.com/intent/post";
const LINK_WEIGHT = 23;
const MAX_WEIGHTED_CHARS = 280;

/** Strip leading '#' from a hashtag and trim whitespace */
export function normalizeHashtag(tag: string): string {
  return tag.trim().replace(/^#+/, "");
}

/** Weighted character count as X counts it (links = 23 chars) */
export function weightedLength(opts: IntentOptions): number {
  let weight = opts.text.length;
  if (opts.url) weight += LINK_WEIGHT;
  if (opts.hashtags?.length) {
    // hashtags appended as "#tag " in composer
    for (const tag of opts.hashtags) {
      weight += normalizeHashtag(tag).length + 2; // '#' + space
    }
  }
  return weight;
}

/** Build the prefilled composer URL. Returns null if over limit. */
export function buildIntentUrl(opts: IntentOptions): string | null {
  if (!opts.text.trim()) return null;
  if (weightedLength(opts) > MAX_WEIGHTED_CHARS) return null;

  const params = new URLSearchParams();
  params.set("text", opts.text);
  if (opts.url) params.set("url", opts.url);
  if (opts.hashtags?.length) {
    const tags = opts.hashtags.map(normalizeHashtag).filter(Boolean);
    if (tags.length) params.set("hashtags", tags.join(","));
  }
  if (opts.via) params.set("via", opts.via.replace(/^@/, ""));
  if (opts.inReplyTo) params.set("in_reply_to", opts.inReplyTo);

  return `${X_INTENT_BASE}?${params.toString()}`;
}
