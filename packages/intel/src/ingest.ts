// v1 read-only ingestion. Boundary: public posts only, never any write/action endpoints.
// Provider: twitterapi.io-compatible HTTP API (read-only GETs). Key + base url configurable.

import type { IntelProvider, IntelQuery, RawIntelItem } from "./index.js";

export const TWEET_COST_USD = 0.00015; // ~$0.15 per 1k tweets (twitterapi.io list price)
export const MONTHLY_CAP_USD = 2.0;

export class TwitterApiIoProvider implements IntelProvider {
  name = "twitterapi.io";
  readonly readonly = true as const;
  constructor(private apiKey: string, private baseUrl = "https://api.twitterapi.io") {}

  async fetch(query: IntelQuery): Promise<RawIntelItem[]> {
    const limit = Math.min(query.limit ?? 20, 50);
    if (query.kind === "account") {
      const handle = query.value.replace(/^@/, "");
      const url = `${this.baseUrl}/twitter/user/last_tweets?userName=${encodeURIComponent(handle)}`;
      const data = await this.get(url);
      // user endpoint nests under data key
      const inner = (data.data ?? data) as Record<string, unknown>;
      const tweets = (inner.tweets ?? []) as Array<Record<string, unknown>>;
      return tweets.slice(0, limit).map((t) => this.map(t, handle));
    }
    const url = `${this.baseUrl}/twitter/tweet/advanced_search?query=${encodeURIComponent(query.value)}&queryType=Latest`;
    const data = await this.get(url);
    const tweets = (data.tweets ?? []) as Array<Record<string, unknown>>;
    return tweets.slice(0, limit).map((t) => this.map(t, null));
  }

  private async get(url: string): Promise<Record<string, unknown>> {
    const res = await fetch(url, { headers: { "x-api-key": this.apiKey } });
    if (!res.ok) throw new Error(`intel provider ${res.status}: ${(await res.text()).slice(0, 150)}`);
    return (await res.json()) as Record<string, unknown>;
  }

  private map(t: Record<string, unknown>, fallbackHandle: string | null): RawIntelItem {
    const author = (t.author ?? {}) as Record<string, unknown>;
    const handle = (author.userName as string) ?? fallbackHandle ?? "unknown";
    const id = String(t.id ?? "");
    return {
      externalId: id,
      authorHandle: handle,
      url: (t.url as string) ?? `https://x.com/${handle}/status/${id}`,
      text: String(t.text ?? ""),
      postedAt: (t.createdAt as string) ?? undefined,
      metrics: {
        likes: (t.likeCount as number) ?? 0,
        reposts: (t.retweetCount as number) ?? 0,
        replies: (t.replyCount as number) ?? 0,
        views: (t.viewCount as number) ?? 0,
      },
    };
  }
}

/** Pure: decide which items are new (dedupe against existing external ids). */
export function dedupeItems(items: RawIntelItem[], existingIds: Set<string>): RawIntelItem[] {
  return items.filter((i) => i.externalId && !existingIds.has(i.externalId));
}

/** Pure: monthly cost-cap check. */
export function capExceeded(spentThisMonth: number, cap = MONTHLY_CAP_USD): boolean {
  return spentThisMonth >= cap;
}

/** Pure: estimate cost of a fetch batch. */
export function estimateCost(tweetsFetched: number): number {
  return tweetsFetched * TWEET_COST_USD;
}
