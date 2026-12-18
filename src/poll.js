// How often the page asks for the feed: often while someone is looking, never while the tab is hidden.
export const POLL_MS = Object.freeze({ visible: 12_000, backoff: 60_000 });
export const BACKOFF_AFTER_FAILS = 3;
/** Staff presence changes at most every 2 minutes (the Worker's Teams poll), so the page asks once a minute. */
export const STAFF_POLL_MS = 60_000;
/** A feed request that takes longer than this counts as failed, so one hung request can't stop polling. */
export const FEED_TIMEOUT_MS = 10_000;

/** Milliseconds until the next poll, or null to stop until the tab is visible again. @param {boolean} hidden @param {number} fails */
export const pollDelay = (hidden, fails) => (hidden ? null : fails >= BACKOFF_AFTER_FAILS ? POLL_MS.backoff : POLL_MS.visible);
