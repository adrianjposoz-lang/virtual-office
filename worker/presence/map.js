// Microsoft Graph presence -> one of five fixed codes. Only the user id and the code ever leave this file:
// statusMessage, outOfOfficeSettings, workLocation and any other field are never read.

/** @typedef {'available' | 'busy' | 'in_meeting' | 'away' | 'offline'} PresenceCode */
/** @typedef {{ userId: string, code: PresenceCode }} Presence */

/** @type {ReadonlyArray<PresenceCode>} */
export const PRESENCE_CODES = Object.freeze(['available', 'busy', 'in_meeting', 'away', 'offline']);

/** Every Graph `availability` value. Anything else is unrecognised and dropped. */
const BY_AVAILABILITY = /** @type {Readonly<Record<string, PresenceCode>>} */ (Object.freeze({
  Available: 'available',
  AvailableIdle: 'away',
  Busy: 'busy',
  BusyIdle: 'busy',
  DoNotDisturb: 'busy',
  Focusing: 'busy',
  InACall: 'in_meeting',
  InAMeeting: 'in_meeting',
  Presenting: 'in_meeting',
  Away: 'away',
  BeRightBack: 'away',
  Offline: 'offline',
  PresenceUnknown: 'offline',
}));

/** Activities that mean a meeting or call, including a calendar block (availability Busy, activity InAMeeting). */
const MEETING_ACTIVITIES = new Set(['InACall', 'InAConferenceCall', 'InAMeeting', 'Presenting']);

/**
 * The code for one Graph availability/activity pair, or null when the availability is not a known value.
 * A meeting activity turns busy time into in_meeting; it never overrides away, available or offline.
 * @param {unknown} availability @param {unknown} [activity] @returns {PresenceCode | null}
 */
export function presenceCode(availability, activity) {
  if (typeof availability !== 'string' || !Object.hasOwn(BY_AVAILABILITY, availability)) return null;
  const code = BY_AVAILABILITY[availability];
  return code === 'busy' && typeof activity === 'string' && MEETING_ACTIVITIES.has(activity) ? 'in_meeting' : code;
}

/**
 * Parse one entry of Graph's presence `value` list into {userId, code}, or null when it can't be mapped.
 * @param {unknown} raw @returns {Presence | null}
 */
export function toPresence(raw) {
  if (typeof raw !== 'object' || raw === null) return null;
  const { id, availability, activity } = /** @type {Record<string, unknown>} */ (raw);
  const code = presenceCode(availability, activity);
  return typeof id === 'string' && id !== '' && code !== null ? { userId: id, code } : null;
}
