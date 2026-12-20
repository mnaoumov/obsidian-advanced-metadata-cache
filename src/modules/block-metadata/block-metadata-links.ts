/**
 * @file
 *
 * Decides which string values of a metadata fence are links, and where they lead, the way Obsidian's own Properties
 * panel decides it for a `text` property and for each member of a list property, so the panel reads like note
 * properties.
 *
 * It is a port of the link detection Obsidian 1.16 runs when it renders a property value (the `text` widget and every
 * `multitext` pill call the same function). Only a value that is WHOLLY one link counts:
 *
 * - `[[target]]` and `[[target|alias]]` are internal links.
 * - `[text](destination)` is an internal link when the destination is relative (it holds no `:`, or starts with `./`
 *   or `../`), URI-decoded; otherwise it is an external link. `<destination>` loses its angle brackets.
 * - A value with no space that parses as a URL is an external link, unless its scheme is `javascript:`, `vbscript:` or
 *   `data:`.
 * - An e-mail address is an external `mailto:` link.
 *
 * An embed (`![[x]]`, `![x](y)`) is not a link there, and is not one by that rule.
 *
 * {@link parseBlockMetadataValueParts} goes further, as `Frontmatter Markdown Links` does for note properties (issue
 * #15): a value that is not wholly one link is split by `@mnaoumov/obsidian-lib`'s `parseLinks`, the parser that plugin
 * renders with, into text and links, so an embed is a link to its target and every link of a value holding several is
 * its own link, with the text between them kept as text.
 */

import { parseLinks } from '@mnaoumov/obsidian-lib/parse-link';
import {
  getMandatoryNamedGroup,
  getOptionalNamedGroup
} from '@mnaoumov/typescript-lib/reg-exp';

/**
 * A value of a metadata fence that is a link.
 */
export interface BlockMetadataLink {
  /**
   * Where the link leads: a link text for an internal link, a URL for an external one.
   */
  readonly href: string;

  /**
   * Whether the link leads to a note (`internal`) or outside the vault (`external`).
   */
  readonly kind: 'external' | 'internal';

  /**
   * The text the link shows.
   */
  readonly text: string;
}

/**
 * A part of a value of a metadata fence: a run of plain text, or a link.
 */
export type BlockMetadataValuePart = BlockMetadataLink | string;

const MARKDOWN_LINK_REG_EXP = /^!?\[(?<Text>.*?)\]\(\s*(?:(?<Destination><[^>]*?>|[^ "]+?)(?:\s+(?:[^ ]+|"[^"]+"|'[^']+'|\([^']+\)))?)?\s*\)$/;

// Obsidian's own e-mail test: anchored at the start only, as Obsidian has it.
const EMAIL_REG_EXP = /^(?:[^<>()[\]\\.,;:\s@"`]+(?:\.[^<>()[\]\\.,;:\s@"]+)*|".+")@(?:\[\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\]|(?:[a-zA-Z\-0-9]+\.)+[a-zA-Z]{2,})\b/;

// Schemes without their `:`, as `URL.protocol` minus its last character.
const UNSAFE_SCHEMES = new Set(['data', 'javascript', 'vbscript']);

const NO_BREAK_SPACE = '\u{A0}';

/**
 * Reads a value of a metadata fence as a link, the way Obsidian's Properties panel reads a property value.
 *
 * @param value - The string value.
 * @returns The link, or `null` when the value is not wholly one link.
 */
export function parseBlockMetadataLink(value: string): BlockMetadataLink | null {
  if (value.startsWith('[[') && value.endsWith(']]')) {
    return parseWikilink(value.slice('[['.length, -']]'.length));
  }

  if (value.startsWith('[') && value.endsWith(')')) {
    return parseMarkdownLink(value);
  }

  if (!value.includes(' ') && isSafeUrl(value)) {
    return { href: value, kind: 'external', text: value };
  }

  if (EMAIL_REG_EXP.test(value)) {
    return { href: `mailto:${value}`, kind: 'external', text: value };
  }

  return null;
}

/**
 * Splits a value of a metadata fence into plain text and links, the way `Frontmatter Markdown Links` renders a property
 * value. A value that is wholly one link is read by {@link parseBlockMetadataLink}, exactly as Obsidian's Properties
 * panel reads it. Any other value is scanned for every link it holds, embeds included, with `www.` literals left as
 * text, as Obsidian leaves them in a property; a bare URL there keeps a trailing sentence mark, as `parseLinks` reads it. A link whose scheme could run code (`javascript:`, `vbscript:`, `data:`)
 * stays text.
 *
 * @param value - The string value.
 * @returns The parts in order, or `null` when the value holds no link.
 */
export function parseBlockMetadataValueParts(value: string): null | readonly BlockMetadataValuePart[] {
  // A skipped link leaves its raw text in the run of text around it.
  const parseLinkResults = parseLinks(value, { shouldRecognizeWwwAutolinkLiterals: false })
    .filter((parseLinkResult) => !parseLinkResult.isExternal || isSafeUrl(parseLinkResult.url));

  // Obsidian's whole-value rule reads `[[a]] and [[b]]` as one wikilink, so it decides only a value that holds at most
  // one link spanning all of it.
  const [firstResult] = parseLinkResults;
  const isAtMostOneWholeLink = !firstResult
    || (parseLinkResults.length === 1 && firstResult.startOffset === 0 && firstResult.endOffset === value.length);
  if (isAtMostOneWholeLink) {
    const wholeLink = parseBlockMetadataLink(value);
    if (wholeLink && (wholeLink.kind === 'internal' || isSafeUrl(wholeLink.href))) {
      return [wholeLink];
    }
  }

  const parts: BlockMetadataValuePart[] = [];
  let textStart = 0;
  for (const parseLinkResult of parseLinkResults) {
    if (textStart < parseLinkResult.startOffset) {
      parts.push(value.slice(textStart, parseLinkResult.startOffset));
    }

    const alias = parseLinkResult.unescapedAlias ?? parseLinkResult.alias;
    parts.push({
      href: parseLinkResult.url,
      kind: parseLinkResult.isExternal ? 'external' : 'internal',
      // An empty alias (`[[Target|]]`) shows the target, as `parseBlockMetadataLink` reads it.
      text: alias === undefined || alias === '' ? toDisplayText(parseLinkResult.url) : alias
    });
    textStart = parseLinkResult.endOffset;
  }

  if (parts.length === 0) {
    return null;
  }

  if (textStart < value.length) {
    parts.push(value.slice(textStart));
  }

  return parts;
}

function decodeUriSafely(uri: string): string {
  try {
    return decodeURI(uri);
  } catch {
    return uri;
  }
}

function isRelativeDestination(destination: string): boolean {
  return destination.startsWith('./') || destination.startsWith('../') || !destination.includes(':');
}

function isSafeUrl(value: string): boolean {
  if (!value) {
    return false;
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }

  return !UNSAFE_SCHEMES.has(url.protocol.slice(0, -1));
}

function normalizeLinktext(linktext: string): string {
  return linktext.replaceAll(NO_BREAK_SPACE, ' ').trim().normalize('NFC');
}

function parseMarkdownLink(value: string): BlockMetadataLink | null {
  const match = MARKDOWN_LINK_REG_EXP.exec(value);
  if (!match) {
    return null;
  }

  let destination = getOptionalNamedGroup(match, 'Destination');
  if (!destination) {
    return null;
  }

  const text = getMandatoryNamedGroup(match, 'Text');
  if (destination.startsWith('<') && destination.endsWith('>')) {
    destination = destination.slice(1, -1).trim();
  }

  return isRelativeDestination(destination)
    ? { href: decodeUriSafely(destination), kind: 'internal', text }
    : { href: destination, kind: 'external', text };
}

function parseWikilink(inner: string): BlockMetadataLink {
  const pipeIndex = inner.indexOf('|');
  let linktext: string;
  let text: string;
  if (pipeIndex > 0) {
    linktext = inner.slice(0, pipeIndex).trim();
    text = inner.slice(pipeIndex + 1).trim();
  } else {
    linktext = inner.trim();
    text = toDisplayText(linktext);
  }

  // A pipe escaped for a table (`[[a\|b]]`) leaves a backslash behind.
  if (linktext.endsWith('\\')) {
    linktext = linktext.slice(0, -1);
  }

  linktext = normalizeLinktext(linktext);

  // Obsidian's panel shows an empty alias (`[[Target|]]`) as an empty link; showing the target is the only useful
  // reading of it, and the one Reading view gives the same link in a note's body.
  return { href: linktext, kind: 'internal', text: text || toDisplayText(linktext) };
}

function toDisplayText(linktext: string): string {
  return linktext.split('#').filter(Boolean).join(' > ').trim();
}
