import { ensureNonNullable } from '@mnaoumov/typescript-lib/type-guards';
import {
  apiVersion,
  sanitizeHTMLToDom
} from 'obsidian';

import type {
  HtmlDiagnostic,
  HtmlRange
} from '../../plugin-api.ts';

const DEFAULT_MAX_CACHED_FRAGMENTS = 2048;
const WRAPPERS = new Map([
  ['caption', ['table']],
  ['col', ['table', 'colgroup']],
  ['colgroup', ['table']],
  ['optgroup', ['select']],
  ['option', ['select']],
  ['tbody', ['table']],
  ['td', ['table', 'tbody', 'tr']],
  ['tfoot', ['table']],
  ['th', ['table', 'tbody', 'tr']],
  ['thead', ['table']],
  ['tr', ['table', 'tbody']]
]);

/**
Validates candidates once per fragment, namespace and runtime version in this module lifetime.
*/
export class HtmlValidation {
  private readonly cache = new Map<string, readonly HtmlDiagnostic['kind'][]>();
  private inertDocument: Document | null = null;
  private readonly records = new WeakMap<readonly HtmlRange[], readonly HtmlDiagnostic[]>();

  /**
   * @param maxCachedFragments - How many fragment answers the memo holds before it starts over.
   */
  public constructor(private readonly maxCachedFragments = DEFAULT_MAX_CACHED_FRAGMENTS) {}

  /**
   * Validates only indexed opening tags. Browser normalization alone is not a sanitizer change.
   * Foreign vocabulary is judged by the sanitizer, never a handwritten tag-name blacklist.
   *
   * @param ranges - Indexed source candidates.
   * @returns Findings with original positions; source is never changed.
   */
  public diagnose(ranges: readonly HtmlRange[]): HtmlDiagnostic[] {
    const previous = this.records.get(ranges);
    if (previous) {
      return copyDiagnostics(previous);
    }
    const diagnostics = ranges.flatMap((range) => {
      if (range.kind !== 'tag' || range.isClosing || range.tagName === null) {
        return [];
      }
      const key = JSON.stringify([apiVersion, range.namespace, range.html]);
      let kinds = this.cache.get(key);
      if (!kinds) {
        // A document with no browsing context: its elements never fetch, run or render anything.
        this.inertDocument ??= activeDocument.implementation.createHTMLDocument('');
        kinds = validateTag(range, this.inertDocument);
        if (this.cache.size >= this.maxCachedFragments) {
          this.cache.clear();
        }
        this.cache.set(key, kinds);
      }
      return kinds.map((kind) => ({ kind, range }));
    });
    this.records.set(ranges, diagnostics);
    return copyDiagnostics(diagnostics);
  }
}

function copyDiagnostics(diagnostics: readonly HtmlDiagnostic[]): HtmlDiagnostic[] {
  return diagnostics.map(({ kind, range }) => ({
    kind,
    range: { ...range, position: { end: { ...range.position.end }, start: { ...range.position.start } } }
  }));
}

function findElement(fragment: DocumentFragment, name: string): Element | null {
  // The HTML parser restores SVG camel case (linearGradient, foreignObject); source keys stay lowercase.
  return [...fragment.querySelectorAll('*')].find((element) => element.localName.toLowerCase() === name) ?? null;
}

/**
 * Runs Obsidian's own sanitizer without letting its answer reach the live document.
 *
 * `sanitizeHTMLToDom` is `document.importNode(DOMPurify.sanitize(html, ...), true)` (Obsidian 1.15.1): DOMPurify
 * parses into an inert document, and the import then clones every node into the window's document, where each
 * `<img src>`, `<video poster>` and the like starts a real request. A diagnostic sweep over a vault fetched every
 * image of every note that way, and logged `net::ERR_FILE_NOT_FOUND` for each missing one. For the duration of
 * the synchronous call the import hands DOMPurify's inert fragment back unchanged; the elements and attributes are
 * the same nodes, so the comparison is unaffected.
 *
 * @param html - The fragment to sanitize.
 * @returns The sanitizer's answer, owned by an inert document.
 */
function sanitizeInertly(html: string): DocumentFragment {
  // eslint-disable-next-line obsidian-dev-toolkit/prefer-active-window -- Obsidian's sanitizer imports into the main window's `document`, whichever window is active.
  const liveDocument = window.document;
  const ownImportNode = Object.getOwnPropertyDescriptor(liveDocument, 'importNode');
  Object.defineProperty(liveDocument, 'importNode', {
    configurable: true,
    value: <T extends Node>(node: T): T => node,
    writable: true
  });
  try {
    return sanitizeHTMLToDom(html);
  } finally {
    if (ownImportNode) {
      Object.defineProperty(liveDocument, 'importNode', ownImportNode);
    } else {
      Reflect.deleteProperty(liveDocument, 'importNode');
    }
  }
}

function validateTag(range: HtmlRange, inertDocument: Document): HtmlDiagnostic['kind'][] {
  const name = ensureNonNullable(range.tagName);
  const wrappers = range.namespace === 'svg' && name !== 'svg'
    ? ['svg']
    : (range.namespace === 'mathml' && name !== 'math' ? ['math'] : WRAPPERS.get(name) ?? []);
  const html = `${wrappers.map((tag) => `<${tag}>`).join('') + range.html}</${name}>${[...wrappers].reverse().map((tag) => `</${tag}>`).join('')}`;
  const sanitized = sanitizeInertly(html);
  // Parse the original in a document with no browsing context; nothing is attached, loaded or executed.
  const parser = inertDocument.createRange();
  // The body context is the one a template's content gave the parse.
  parser.selectNodeContents(inertDocument.body);
  // eslint-disable-next-line no-unsanitized/method -- The original must remain unsanitized for comparison; parsing stays in an inert document and the result is never attached.
  const original = findElement(parser.createContextualFragment(html), name);
  const kept = findElement(sanitized, name);
  const kinds: HtmlDiagnostic['kind'][] = [];
  if (range.namespace === 'html' && !name.includes('-') && original?.constructor.name === 'HTMLUnknownElement') {
    kinds.push('unknown');
  }
  if (original && (!kept || [...original.attributes].some((attribute) => kept.getAttribute(attribute.name) !== attribute.value))) {
    kinds.push('sanitized');
  }
  return kinds;
}
