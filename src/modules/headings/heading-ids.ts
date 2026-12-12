/**
 * @file
 *
 * The stable id of a tracked heading: a readable word handle (`charlie-delta`) that names one heading of one note for
 * as long as the `headings` module follows it, through renames, moves and level changes.
 *
 * Obsidian has no identity for a heading, so the index works one out by pairing each parse with the previous one
 * (`matchHeadings`), and the id rides that pairing exactly like the `created` time does. It is what the heading times
 * line's fold state is keyed by, so two headings of the same text keep separate states and a renamed heading keeps its
 * unfolded line.
 *
 * An id is lowercase ASCII words joined by `-`, which is also a valid Obsidian block id, so a later opt-in can write it
 * into the note as `^charlie-delta` with no re-keying. It is unique within its note, which is all the fold state needs,
 * since that state is kept per note.
 *
 * It is derived, not random: the seed is a hash of the heading's text and how many earlier headings of the note share
 * that text, stepping on to the next handle while the handle is taken. So a note first tracked on two devices gives
 * its headings the same ids on both, and a record saved before ids existed gets the same id on every load until the
 * next save writes it down.
 */

import { ensureNonNullable } from '@mnaoumov/typescript-lib/type-guards';

import { hashText } from './text-hash.ts';

/**
 * The words a handle is made of: the NATO spelling alphabet, lowercase, with no `-` inside a word.
 */
const HEADING_ID_WORDS = [
  'alpha',
  'bravo',
  'charlie',
  'delta',
  'echo',
  'foxtrot',
  'golf',
  'hotel',
  'india',
  'juliett',
  'kilo',
  'lima',
  'mike',
  'november',
  'oscar',
  'papa',
  'quebec',
  'romeo',
  'sierra',
  'tango',
  'uniform',
  'victor',
  'whiskey',
  'xray',
  'yankee',
  'zulu'
] as const;

const MIN_HEADING_ID_WORD_COUNT = 2;
const TWO_WORD_HANDLE_COUNT = HEADING_ID_WORDS.length ** MIN_HEADING_ID_WORD_COUNT;
const HASH_RADIX = 36;

/**
 * What {@link assignHeadingIds} works on: a heading's text and, when it has one already, its id.
 */
export interface HeadingIdCandidate {
  readonly id?: string | undefined;
  readonly text: string;
}

/**
 * Gives every heading of a note that has no id one, unique within the note and never one a heading of the note
 * already holds.
 *
 * @param headings - The note's headings, in document order.
 * @returns Their ids, in the same order: the heading's own where it has one.
 */
export function assignHeadingIds(headings: readonly HeadingIdCandidate[]): string[] {
  const usedIds = new Set<string>();
  for (const heading of headings) {
    if (heading.id !== undefined) {
      usedIds.add(heading.id);
    }
  }

  const occurrencesByText = new Map<string, number>();
  return headings.map((heading) => {
    const occurrence = occurrencesByText.get(heading.text) ?? 0;
    occurrencesByText.set(heading.text, occurrence + 1);
    if (heading.id !== undefined) {
      return heading.id;
    }

    const id = createHeadingId(`${heading.text}\n${String(occurrence)}`, usedIds);
    usedIds.add(id);
    return id;
  });
}

/**
 * Whether a value is shaped like a heading id: lowercase ASCII letters and digits, in words joined by `-`.
 *
 * @param value - The value.
 * @returns Whether it is.
 */
export function isHeadingId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
}

/**
 * Derives a handle from a seed, stepping on while the handle is taken. Two words while any two-word handle is left,
 * then three and more, so it always ends.
 *
 * @param seed - What the handle is derived from.
 * @param usedIds - The handles already taken in the note.
 * @returns The handle.
 */
function createHeadingId(seed: string, usedIds: ReadonlySet<string>): string {
  const start = Number.parseInt(hashText(seed), HASH_RADIX) % TWO_WORD_HANDLE_COUNT;
  for (let value = start;; value++) {
    const id = encodeHeadingId(value);
    if (!usedIds.has(id)) {
      return id;
    }
  }
}

/**
 * Writes a number as words, at least two of them, least significant first. Distinct numbers give distinct handles.
 *
 * @param value - The number.
 * @returns The handle.
 */
function encodeHeadingId(value: number): string {
  const words: string[] = [];
  let rest = value;
  while (words.length < MIN_HEADING_ID_WORD_COUNT || rest > 0) {
    words.push(ensureNonNullable(HEADING_ID_WORDS[rest % HEADING_ID_WORDS.length]));
    rest = Math.floor(rest / HEADING_ID_WORDS.length);
  }
  return words.join('-');
}
