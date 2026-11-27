/**
 * @mentions, shared by the server (validate what the browser claims) and the browser (suggestions
 * and highlighting). Pure functions, no imports.
 *
 * A tag is the text "@Full Name" inside the message. The browser also sends the ids of the people
 * it tagged; the server keeps a tag only when that person is really a member of the room AND
 * "@their name" is really in the text.
 */

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A tag ends at a space, punctuation or the end of the text, never in the middle of a longer word
// (so "@Bala" does not match inside "@Balaji").
const AFTER = '(?![\\p{L}\\p{N}_])';

/** Regex for one name; `giu` flags are added by the caller when needed. */
const tagPattern = (name) => `@${escapeRegExp(name)}${AFTER}`;

/** Does the text contain "@name" as a whole tag? (case-insensitive: phones auto-capitalise) */
export const hasTag = (body, name) => new RegExp(tagPattern(name), 'iu').test(body);

/**
 * Server side. `requested` = ids the browser sent, `members` = [{ userId, name }] of people who may
 * be tagged. Returns [{ userId, name }] (unique, no self-tags, capped).
 */
export function resolveMentions({ body, requested = [], members, selfId, max = 10 }) {
  const byId = new Map(members.map((m) => [String(m.userId), m]));
  const out = [];
  const seen = new Set();
  for (const id of requested) {
    const key = String(id);
    const member = byId.get(key);
    if (!member || seen.has(key) || key === String(selfId)) continue;
    if (!hasTag(body, member.name)) continue;
    seen.add(key);
    out.push({ userId: key, name: member.name });
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Browser side. Cuts a message into pieces so tags can be drawn highlighted:
 *   [{ text: 'hi ' }, { text: '@Bala Kumar', mention: { id, name } }, { text: ' look' }]
 * Longest names first, so "@Bala Kumar" wins over "@Bala".
 */
export function splitByMentions(body, mentions = []) {
  if (!body || mentions.length === 0) return [{ text: body ?? '' }];
  const sorted = [...mentions].sort((a, b) => b.name.length - a.name.length);
  const regex = new RegExp(sorted.map((m) => tagPattern(m.name)).join('|'), 'giu');
  const parts = [];
  let last = 0;
  for (const match of body.matchAll(regex)) {
    const matched = match[0];
    const person = sorted.find((m) => matched.slice(1).toLowerCase() === m.name.toLowerCase());
    if (match.index > last) parts.push({ text: body.slice(last, match.index) });
    parts.push({ text: matched, mention: person ?? null });
    last = match.index + matched.length;
  }
  if (last < body.length) parts.push({ text: body.slice(last) });
  return parts;
}

/**
 * Browser side: is the caret right after an "@word"? Returns { start, query } or null.
 * The "@" must start the text or follow whitespace (so e-mail addresses never open the picker).
 */
export function activeMentionQuery(text, caret) {
  const before = text.slice(0, caret);
  const match = /(^|\s)@([^\s@]{0,30})$/u.exec(before);
  if (!match) return null;
  return { start: caret - match[2].length - 1, query: match[2] };
}

/** Members whose name starts with (or has a word starting with) what was typed after "@". */
export function filterMembers(members, query, limit = 6) {
  const q = query.trim().toLowerCase();
  const starts = [];
  const contains = [];
  for (const m of members) {
    const name = m.name.toLowerCase();
    if (!q || name.startsWith(q)) starts.push(m);
    else if (name.split(/\s+/).some((w) => w.startsWith(q))) contains.push(m);
  }
  return [...starts, ...contains].slice(0, limit);
}
