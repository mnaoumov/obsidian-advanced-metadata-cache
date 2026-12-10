/**
 * @file
 *
 * The pure half of the opt-in in-note heading anchor: a heading's stable id written into the note as an Obsidian
 * block id on the line AFTER the heading, and its `created` time written into the note's properties, keyed by
 * that id.
 *
 * ```markdown
 * ---
 * advanced-metadata-cache:
 *   headings:
 *     charlie-delta:
 *       created: 2026-12-08T12:34:56
 * ---
 *
 * # alpha bravo
 * ^charlie-delta
 * ```
 *
 * Never on the heading line: Obsidian resolves `[[note#alpha bravo]]` by comparing the WHOLE heading text, so a
 * `^id` or a comment there becomes part of the heading and every existing heading link stops resolving. A lone
 * `^id` on a following line, with or without a blank line between, attaches to the heading and leaves its text
 * clean, and `[[note#^charlie-delta]]` links to it without this plugin too.
 *
 * Only `created` is written: `modified` changes on every edit and `seen` on every view, so writing them would
 * rewrite the note while it is being typed in. They stay in the index and its shared journals.
 */

import { isHeadingId } from './heading-ids.ts';

/**
 * The property this plugin keeps its in-note data under.
 */
export const HEADING_ANCHORS_PROPERTY_NAME = 'advanced-metadata-cache';

/**
 * The key, under {@link HEADING_ANCHORS_PROPERTY_NAME}, of the map from heading id to its written times. A note
 * carrying it is opted in whatever the folder setting says.
 */
export const HEADING_ANCHORS_HEADINGS_KEY = 'headings';

const BLOCK_ID_LINE_REG_EXP = /^\s*\^(?<id>[A-Za-z0-9-]+)\s*$/;
const PAD_LENGTH = 2;
const YEAR_PAD_LENGTH = 4;

/**
 * The anchor line found under one heading.
 */
export interface HeadingAnchor {
  /**
   * The block id written there, without its `^`.
   */
  readonly id: string;

  /**
   * The zero-based line it is on.
   */
  readonly line: number;
}

/**
 * What {@link planHeadingAnchorWrite} needs to know about one heading.
 */
export interface HeadingAnchorTarget {
  readonly created: null | number;
  readonly id: string;
  readonly line: number;
}

/**
 * What a note needs written, or `null` from {@link planHeadingAnchorWrite} when nothing.
 */
export interface HeadingAnchorWritePlan {
  /**
   * The note's new content, or `null` when no anchor line changes.
   */
  readonly content: null | string;

  /**
   * The new value of the `headings` map, or `null` when the properties stay as they are.
   */
  readonly headings: null | Record<string, Record<string, unknown>>;
}

/**
 * Lines to insert into a note, before one of its lines.
 */
interface AnchorInsertion {
  /**
   * The line to insert before.
   */
  readonly line: number;

  /**
   * The lines to insert.
   */
  readonly texts: string[];
}

interface PlanHeadingAnchorWriteParams {
  readonly content: string;
  readonly existingHeadings: null | Readonly<Record<string, unknown>>;
  readonly targets: readonly HeadingAnchorTarget[];
}

/**
 * Writes a time as the local date and time with seconds, the form a `datetime` property shows.
 *
 * @param time - Milliseconds since the epoch.
 * @returns `YYYY-MM-DDTHH:mm:ss`, in the device's zone.
 */
export function formatAnchorTime(time: number): string {
  const date = new Date(time);
  const year = String(date.getFullYear()).padStart(YEAR_PAD_LENGTH, '0');
  return `${year}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/**
 * Reads the `headings` map of a note's properties.
 *
 * @param frontmatter - The note's properties.
 * @returns The map, an empty one when the key is there with no value, or `null` when the note does not carry it.
 */
export function getAnchoredHeadings(frontmatter: unknown): null | Readonly<Record<string, unknown>> {
  if (!isRecord(frontmatter)) {
    return null;
  }

  const pluginData = frontmatter[HEADING_ANCHORS_PROPERTY_NAME];
  if (!isRecord(pluginData) || !Object.hasOwn(pluginData, HEADING_ANCHORS_HEADINGS_KEY)) {
    return null;
  }

  const headings = pluginData[HEADING_ANCHORS_HEADINGS_KEY];
  return isRecord(headings) ? headings : {};
}

/**
 * The anchors a note's headings can be identified by: a usable heading id, not already claimed by an earlier
 * heading. A copy-pasted section's anchor is a duplicate, and its heading is given a fresh id that the next write
 * puts on its line.
 *
 * @param anchors - What {@link readHeadingAnchors} found.
 * @returns The id each heading is known by, or `null`.
 */
export function getUsableAnchorIds(anchors: readonly (HeadingAnchor | null)[]): (null | string)[] {
  const seenIds = new Set<string>();
  return anchors.map((anchor) => {
    if (!anchor || !isHeadingId(anchor.id) || seenIds.has(anchor.id)) {
      return null;
    }

    seenIds.add(anchor.id);
    return anchor.id;
  });
}

/**
 * Reads a time written by {@link formatAnchorTime}, or by the user in any form `Date` reads.
 *
 * @param value - The property value.
 * @returns Milliseconds since the epoch, or `null` when it is not a time.
 */
export function parseAnchorTime(value: unknown): null | number {
  if (typeof value !== 'string' || value.trim() === '') {
    return null;
  }

  const time = new Date(value.trim()).getTime();
  return Number.isNaN(time) ? null : time;
}

/**
 * Works out what a note needs written so every heading carries its id on the line after it and every known
 * `created` time is in its properties.
 *
 * A heading whose anchor line holds an id that is not a heading id (`^Custom`) is left alone, line and properties:
 * that block id is the user's. Entries for ids no heading carries any more are dropped, and an entry's other keys
 * are kept. A `created` already written wins over the index's, so a time the user corrected is never put back.
 *
 * @param params - The note's content as recorded, its headings and its current `headings` map.
 * @returns The plan, or `null` when the note is up to date.
 */
export function planHeadingAnchorWrite(params: PlanHeadingAnchorWriteParams): HeadingAnchorWritePlan | null {
  const { content, existingHeadings, targets } = params;
  const lineBreak = content.includes('\r\n') ? '\r\n' : '\n';
  const lines = content.split(/\r?\n/);
  const anchors = readHeadingAnchors(lines, targets.map((target) => target.line));

  const insertions: AnchorInsertion[] = [];
  const replacements = new Map<number, string>();
  const nextHeadings: Record<string, Record<string, unknown>> = {};

  for (const [index, target] of targets.entries()) {
    const anchor = anchors[index] ?? null;

    if (anchor && !isHeadingId(anchor.id)) {
      continue;
    }

    if (!anchor) {
      insertions.push(getAnchorInsertion(lines, target));
    } else if (anchor.id !== target.id) {
      replacements.set(anchor.line, `^${target.id}`);
    }

    const existingEntry = existingHeadings?.[target.id];
    const entry: Record<string, unknown> = isRecord(existingEntry) ? { ...existingEntry } : {};
    if (parseAnchorTime(entry['created']) === null && target.created !== null) {
      entry['created'] = formatAnchorTime(target.created);
    }
    if (Object.keys(entry).length > 0) {
      nextHeadings[target.id] = entry;
    }
  }

  let nextContent: null | string = null;
  if (insertions.length > 0 || replacements.size > 0) {
    const nextLines = lines.map((line, index) => replacements.get(index) ?? line);
    for (const insertion of insertions.reverse()) {
      nextLines.splice(insertion.line, 0, ...insertion.texts);
    }
    nextContent = nextLines.join(lineBreak);
  }

  const isUnchanged = existingHeadings === null ? Object.keys(nextHeadings).length === 0 : isSameJson(existingHeadings, nextHeadings);
  const headings = isUnchanged ? null : nextHeadings;

  return nextContent === null && headings === null ? null : { content: nextContent, headings };
}

/**
 * Reads the `created` times a note's properties give its anchored headings.
 *
 * @param frontmatter - The note's properties.
 * @returns The times, keyed by heading id.
 */
export function readAnchoredCreatedTimes(frontmatter: unknown): Map<string, number> {
  const createdTimes = new Map<string, number>();

  for (const [id, entry] of Object.entries(getAnchoredHeadings(frontmatter) ?? {})) {
    if (!isHeadingId(id) || !isRecord(entry)) {
      continue;
    }

    const created = parseAnchorTime(entry['created']);
    if (created !== null) {
      createdTimes.set(id, created);
    }
  }

  return createdTimes;
}

/**
 * Finds the anchor line of each heading: the first non-blank line after it, before the next heading, when that line
 * is a block id alone.
 *
 * @param lines - The note's lines.
 * @param headingLines - The zero-based lines of its headings, in document order.
 * @returns Each heading's anchor, or `null`, in the same order.
 */
export function readHeadingAnchors(lines: readonly string[], headingLines: readonly number[]): (HeadingAnchor | null)[] {
  return headingLines.map((headingLine, index) => {
    const endLine = headingLines[index + 1] ?? lines.length;

    for (let line = headingLine + 1; line < endLine; line++) {
      const text = lines[line] ?? '';
      if (text.trim() === '') {
        continue;
      }

      const id = BLOCK_ID_LINE_REG_EXP.exec(text)?.groups?.['id'];
      return id === undefined ? null : { id, line };
    }

    return null;
  });
}

/**
 * Where a new anchor line goes: after the blank lines under the heading, followed by a blank line of its own, so the
 * line never joins the paragraph below it and the section's text, read without the anchor and the blank lines after
 * it, is what it was. A heading with only blank lines under it gets the anchor straight under it.
 *
 * @param lines - The note's lines.
 * @param target - The heading.
 * @returns The line to insert at and the lines to insert.
 */
function getAnchorInsertion(lines: readonly string[], target: HeadingAnchorTarget): AnchorInsertion {
  const anchorText = `^${target.id}`;
  let line = target.line + 1;
  while (line < lines.length && lines[line]?.trim() === '') {
    line++;
  }

  return line >= lines.length ? { line: target.line + 1, texts: [anchorText] } : { line, texts: [anchorText, ''] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSameJson(first: unknown, second: unknown): boolean {
  return JSON.stringify(first) === JSON.stringify(second);
}

function pad(value: number): string {
  return String(value).padStart(PAD_LENGTH, '0');
}
