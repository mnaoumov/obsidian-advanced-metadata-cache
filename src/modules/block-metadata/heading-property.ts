/**
 * @file
 *
 * Where `Add heading property` writes, worked out from the editor's lines rather than the metadata cache, which may be
 * behind what the user has just typed.
 *
 * The heading is the nearest ATX heading at or above the cursor, outside the frontmatter and outside fenced code. Its
 * metadata fence is the first fence of {@link BLOCK_METADATA_LANGUAGE} under it with only blank lines in between, which
 * is the fence `findBlockMetadata` reads as describing that heading. Fences are recognized as the parser recognizes
 * them: top-level only, indented by at most three spaces.
 */

import type { EditorPosition } from 'obsidian';

import { ensureNonNullable } from '@mnaoumov/typescript-lib/type-guards';

import { BLOCK_METADATA_LANGUAGE } from './block-metadata-parser.ts';

/**
 * The one edit `Add heading property` makes, and where it leaves the cursor.
 */
export interface AddHeadingPropertyPlan {
  /**
   * Where the cursor goes: the start of the new property's line.
   */
  readonly cursor: EditorPosition;

  /**
   * The fence's indentation, which the property's lines take.
   */
  readonly indent: string;

  /**
   * Text to insert, or `null` when the fence already ends with an empty line to type on.
   */
  readonly insertion: HeadingPropertyInsertion | null;
}

/**
 * Text {@link AddHeadingPropertyPlan} inserts.
 */
export interface HeadingPropertyInsertion {
  readonly position: EditorPosition;
  readonly text: string;
}

interface Fence {
  readonly char: string;
  readonly indent: string;
  readonly language: string;
  readonly length: number;
}

const HEADING_REG_EXP = /^ {0,3}#{1,6}(?:[ \t]|$)/u;
const OPENING_FENCE_REG_EXP = /^(?<Indent> {0,3})(?<Fence>`{3,}|~{3,})[ \t]*(?<Language>[^\s`]*)/u;
const CLOSING_FENCE_REG_EXP = /^ {0,3}(?<Fence>`{3,}|~{3,})\s*$/u;
const FRONTMATTER_DELIMITER = '---';

/**
 * How many lines a new fence's empty property line sits below the heading: a blank line, then the opening fence.
 */
const NEW_FENCE_PROPERTY_LINE_OFFSET = 3;

/**
 * Finds the heading whose section holds a line.
 *
 * @param lines - The note's lines.
 * @param line - The line, usually the cursor's.
 * @returns The heading's line, or `null` when no heading is at or above it.
 */
export function findHeadingLineAtOrAbove(lines: readonly string[], line: number): null | number {
  let headingLine: null | number = null;
  let openFence: Fence | null = null;
  let index = skipFrontmatter(lines);

  for (; index <= line && index < lines.length; index++) {
    const text = ensureNonNullable(lines[index]);

    if (openFence) {
      if (isClosingFence(text, openFence)) {
        openFence = null;
      }
      continue;
    }

    const fence = readOpeningFence(text);
    if (fence) {
      openFence = fence;
      continue;
    }

    if (HEADING_REG_EXP.test(text)) {
      headingLine = index;
    }
  }

  return headingLine;
}

/**
 * Plans `Add heading property` for a cursor.
 *
 * @param lines - The note's lines.
 * @param cursorLine - The cursor's line.
 * @returns The plan, or `null` when the cursor is under no heading.
 */
export function planAddHeadingProperty(lines: readonly string[], cursorLine: number): AddHeadingPropertyPlan | null {
  const headingLine = findHeadingLineAtOrAbove(lines, cursorLine);
  if (headingLine === null) {
    return null;
  }

  let line = headingLine + 1;
  while (line < lines.length && isBlank(lines[line])) {
    line++;
  }

  const fence = line < lines.length ? readOpeningFence(ensureNonNullable(lines[line])) : null;
  if (fence?.language === BLOCK_METADATA_LANGUAGE) {
    return planInExistingFence(lines, line, fence);
  }

  const headingText = ensureNonNullable(lines[headingLine]);
  const nextLine = lines[headingLine + 1];
  // A blank line keeps the fence apart from text right under the heading, as the demo vault writes it.
  const trailer = nextLine === undefined || isBlank(nextLine) ? '' : '\n';
  return {
    cursor: { ch: 0, line: headingLine + NEW_FENCE_PROPERTY_LINE_OFFSET },
    indent: '',
    insertion: {
      position: { ch: headingText.length, line: headingLine },
      text: `\n\n\`\`\`${BLOCK_METADATA_LANGUAGE}\n\n\`\`\`${trailer}`
    }
  };
}

function isBlank(text = ''): boolean {
  return text.trim() === '';
}

function isClosingFence(text: string, fence: Fence): boolean {
  const closing = CLOSING_FENCE_REG_EXP.exec(text)?.groups?.['Fence'];
  return closing !== undefined && closing.startsWith(fence.char) && closing.length >= fence.length;
}

function planInExistingFence(lines: readonly string[], openingLine: number, fence: Fence): AddHeadingPropertyPlan {
  let closingLine = openingLine + 1;
  while (closingLine < lines.length && !isClosingFence(ensureNonNullable(lines[closingLine]), fence)) {
    closingLine++;
  }

  const lastContentLine = closingLine - 1;
  // An empty last line, such as the one a new fence is made with, is where the property goes.
  if (lastContentLine > openingLine && isBlank(lines[lastContentLine])) {
    return {
      cursor: { ch: ensureNonNullable(lines[lastContentLine]).length, line: lastContentLine },
      indent: fence.indent,
      insertion: null
    };
  }

  // An unclosed fence runs to the end of the note, so the property goes on a new last line.
  if (closingLine >= lines.length) {
    const lastLine = lines.length - 1;
    return {
      cursor: { ch: fence.indent.length, line: lines.length },
      indent: fence.indent,
      insertion: { position: { ch: ensureNonNullable(lines[lastLine]).length, line: lastLine }, text: `\n${fence.indent}` }
    };
  }

  return {
    cursor: { ch: fence.indent.length, line: closingLine },
    indent: fence.indent,
    insertion: { position: { ch: 0, line: closingLine }, text: `${fence.indent}\n` }
  };
}

function readOpeningFence(text: string): Fence | null {
  const groups = OPENING_FENCE_REG_EXP.exec(text)?.groups;
  if (!groups) {
    return null;
  }

  const fenceText = ensureNonNullable(groups['Fence']);
  return {
    char: fenceText.charAt(0),
    indent: ensureNonNullable(groups['Indent']),
    language: ensureNonNullable(groups['Language']),
    length: fenceText.length
  };
}

function skipFrontmatter(lines: readonly string[]): number {
  if (lines[0]?.trimEnd() !== FRONTMATTER_DELIMITER) {
    return 0;
  }

  for (let index = 1; index < lines.length; index++) {
    const text = lines[index]?.trimEnd();
    if (text === FRONTMATTER_DELIMITER || text === '...') {
      return index + 1;
    }
  }

  // An unclosed frontmatter is not one: Obsidian reads it as text.
  return 0;
}
