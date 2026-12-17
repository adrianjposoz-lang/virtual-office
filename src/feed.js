import { parseFeed } from '../shared/status.js';

/**
 * Tries each feed in order and returns the first one parseFeed accepts, or null when none does.
 * @param {ReadonlyArray<string>} urls @param {ReadonlyArray<string>} bots @param {number} now
 * @param {(url: string) => Promise<unknown>} fetchJson throws when a source can't be reached
 */
export async function loadFeed(urls, bots, now, fetchJson) {
  for (const url of urls) {
    try {
      const feed = parseFeed(await fetchJson(url), bots, now);
      if (feed) return { url, feed };
    } catch { /* try the next source */ }
  }
  return null;
}
