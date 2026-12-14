/**
 * @file
 *
 * The pure half of `Set created time of the heading at the cursor`: which heading the cursor is under, and how a
 * created time is typed and read back.
 *
 * A time is typed as `YYYY-MM-DD`, `YYYY-MM-DD HH:mm` or `YYYY-MM-DD HH:mm:ss`, in the device's local time zone, the
 * zone the heading times line shows. A date alone means its first moment. A `T` may stand for the space, as in ISO 8601.
 *
 * A custom format, a `moment` format string such as `YYYY-MM-DD HH.mm.ss`, is accepted as well, read strictly, and is
 * the form the prompt is prefilled in. The built-in forms are accepted whatever the custom format says.
 */

import { extractDefaultExportInterop } from '@mnaoumov/typescript-lib/object-utils';
import { moment as moment_ } from 'obsidian';

const moment = extractDefaultExportInterop(moment_);

/**
 * What a heading needs for {@link findHeadingIndexAtLine}.
 */
export interface LineHeading {
  readonly line: number;
}

const CREATED_TIME_PATTERN = /^(?<year>\d{4})-(?<month>\d{2})-(?<day>\d{2})(?:[ T](?<hour>\d{2}):(?<minute>\d{2})(?::(?<second>\d{2}))?)?$/;

const MONTH_OFFSET = 1;
const PAD_LENGTH = 2;

/**
 * Finds the heading whose own section holds a line: the last heading on or above it.
 *
 * @param headings - The note's headings, in document order.
 * @param line - The zero-based line.
 * @returns The heading's index, or `null` for a line above the first heading.
 */
export function findHeadingIndexAtLine(headings: readonly LineHeading[], line: number): null | number {
  let found: null | number = null;

  for (const [index, heading] of headings.entries()) {
    if (heading.line > line) {
      break;
    }

    found = index;
  }

  return found;
}

/**
 * Writes a time the way {@link parseCreatedTime} reads it: to the minute, or in the custom format.
 *
 * @param time - The time, in milliseconds since the epoch.
 * @param format - The custom `moment` format; empty for the built-in form.
 * @returns The time in local time, as `YYYY-MM-DD HH:mm` or in the custom format.
 */
export function formatCreatedTime(time: number, format = ''): string {
  const customFormat = format.trim();

  if (customFormat) {
    return moment(time).format(customFormat);
  }

  const date = new Date(time);
  const datePart = [date.getFullYear(), date.getMonth() + MONTH_OFFSET, date.getDate()].map((value) => pad(value)).join('-');
  const timePart = [date.getHours(), date.getMinutes()].map((value) => pad(value)).join(':');
  return `${datePart} ${timePart}`;
}

/**
 * Describes the accepted forms, for the prompt's message on a time it cannot read.
 *
 * @param format - The custom `moment` format; empty for none.
 * @returns The sentence.
 */
export function getCreatedTimeFormatsDescription(format = ''): string {
  const builtIn = 'a date as YYYY-MM-DD, optionally followed by a time as HH:mm or HH:mm:ss';
  const customFormat = format.trim();
  return customFormat ? `Enter a time as ${customFormat}, or ${builtIn}.` : `Enter ${builtIn}.`;
}

/**
 * Reads a typed created time.
 *
 * @param text - What was typed.
 * @param format - The custom `moment` format, read strictly besides the built-in forms; empty for none.
 * @returns The time in milliseconds since the epoch, or `null` when the text is not one of the accepted forms or names
 *   no real moment (`2026-02-30`, `25:00`).
 */
export function parseCreatedTime(text: string, format = ''): null | number {
  const trimmedText = text.trim();
  const groups = CREATED_TIME_PATTERN.exec(trimmedText)?.groups;

  if (!groups) {
    return parseCustomCreatedTime(trimmedText, format.trim());
  }

  const parts = [groups['year'], groups['month'], groups['day'], groups['hour'], groups['minute'], groups['second']].map((part) => Number(part ?? 0));
  const [year = 0, month = 0, day = 0, hour = 0, minute = 0, second = 0] = parts;
  const date = new Date(year, month - MONTH_OFFSET, day, hour, minute, second);

  const isExact = date.getFullYear() === year
    && date.getMonth() === month - MONTH_OFFSET
    && date.getDate() === day
    && date.getHours() === hour
    && date.getMinutes() === minute
    && date.getSeconds() === second;

  return isExact ? date.getTime() : null;
}

function pad(value: number): string {
  return String(value).padStart(PAD_LENGTH, '0');
}

function parseCustomCreatedTime(text: string, format: string): null | number {
  if (!format || !text) {
    return null;
  }

  const parsed = moment(text, format, true);
  return parsed.isValid() ? parsed.valueOf() : null;
}
