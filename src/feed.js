import { parseFeed } from '../shared/status.js';

/**
 * Tries each feed in order and returns the first one parseFeed accepts.
 * With no feed, `reached` says whether any source answered (it had no reports) or none could be fetched.
 * @param {ReadonlyArray<string>} urls @param {ReadonlyArray<string>} bots @param {number} now
 * @param {(url: string) => Promise<unknown>} fetchJson throws when a source can't be reached
 */
export async function loadFeed(urls, bots, now, fetchJson) {
  let reached = false;
  for (const url of urls) {
    try {
      const feed = parseFeed(await fetchJson(url), bots, now);
      reached = true;
      if (feed) return { url, feed, reached };
    } catch { /* try the next source */ }
  }
  return { url: null, feed: null, reached };
}
