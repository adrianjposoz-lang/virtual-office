import { TEAM } from '../src/team.js';

// Which bot slugs each team's key may report for. A team with no slugs here can't post anything.
/** @type {Readonly<Record<string, ReadonlyArray<string>>>} */
export const TEAM_BOTS = Object.freeze({
  adrian: Object.freeze(TEAM.map((b) => b.id)),
  aidan: Object.freeze([]),
  dan: Object.freeze([]),
});

export const DEFAULT_TEAM = 'adrian';
