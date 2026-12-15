/**
 * @file
 *
 * The suggestions `Add heading property` opens at the new property's line: first the property's name, then its value,
 * drawn from the vault's properties the way the core `Add file property` command draws them.
 */

import type {
  App,
  Editor,
  EditorSuggestContext,
  SearchResult,
  TFile
} from 'obsidian';

import { CommandEditorSuggest } from '@mnaoumov/obsidian-lib/editor-suggest';
import {
  parseYaml,
  prepareFuzzySearch,
  sortSearchResults,
  stringifyYaml
} from 'obsidian';

/**
 * A suggestion: a property name or a value of the property just chosen.
 */
export interface HeadingPropertySuggestion {
  /**
   * Whether the property is of a list type, so its value goes on a `- ` item under it.
   */
  readonly isList: boolean;

  /**
   * Whether it is the typed text rather than something the vault holds.
   */
  readonly isNew: boolean;

  readonly kind: 'name' | 'value';

  /**
   * The name or the value, as the vault holds it.
   */
  readonly text: string;
}

/**
 * What {@link HeadingPropertySuggest.openForName} needs.
 */
export interface HeadingPropertySuggestOpenForNameParams {
  readonly editor: Editor;
  readonly file: null | TFile;

  /**
   * The metadata fence's indentation.
   */
  readonly indent: string;
}

type Mode = NameMode | ValueMode;

interface NameMode {
  readonly indent: string;
  readonly kind: 'name';
}

interface RankedText {
  readonly occurrences: number;
  readonly text: string;
}

interface SearchResultWithText {
  readonly match: SearchResult;
  readonly text: string;
}

interface ValueMode {
  readonly isList: boolean;
  readonly kind: 'value';
  readonly propertyName: string;
}

/**
 * The property types Obsidian keeps as a YAML list.
 */
const LIST_WIDGETS = new Set(['aliases', 'multitext', 'tags']);

/**
 * How a list item is indented under its property, as Obsidian writes frontmatter lists.
 */
const LIST_ITEM_PREFIX = '  - ';

/**
 * Suggests a property name at the cursor, then a value for it. Opened only by `Add heading property`, so it never opens
 * while the user types: with the `block-metadata` module off, nothing opens it at all.
 */
export class HeadingPropertySuggest extends CommandEditorSuggest<HeadingPropertySuggestion> {
  private mode: Mode = { indent: '', kind: 'name' };

  public constructor(app: App) {
    super(app);
    this.setInstructions([
      { command: '↑↓', purpose: 'to navigate' },
      { command: '↵', purpose: 'to choose' },
      { command: 'esc', purpose: 'to type it yourself' }
    ]);
  }

  /**
   * Builds the suggestions for the text typed since the suggest was opened: the vault's matches, then the typed text
   * itself when the vault holds no such name or value yet.
   *
   * @param context - The suggest's context.
   * @returns The suggestions.
   */
  public override getSuggestions(context: EditorSuggestContext): HeadingPropertySuggestion[] {
    const mode = this.mode;
    const items = mode.kind === 'name'
      ? Object.values(this.app.metadataCache.getAllPropertyInfos()).map((info) => ({ occurrences: info.occurrences, text: info.name }))
      : this.app.metadataCache.getFrontmatterPropertyValuesForKey(mode.propertyName).map((value) => ({ occurrences: 0, text: value }));
    const toSuggestion = (text: string, isNew: boolean): HeadingPropertySuggestion => ({
      isList: mode.kind === 'name' ? this.isListProperty(text) : mode.isList,
      isNew,
      kind: mode.kind,
      text
    });

    const suggestions = rankTexts(context.query, items).map((text) => toSuggestion(text, false));
    const typed = context.query.trim();
    if (typed && items.every((item) => item.text.toLowerCase() !== typed.toLowerCase())) {
      suggestions.push(toSuggestion(typed, true));
    }

    return suggestions;
  }

  /**
   * Opens the suggest for a property name at the cursor, which must be at the start of an empty property line.
   *
   * @param params - Where to open it.
   * @returns Whether it opened.
   */
  public openForName(params: HeadingPropertySuggestOpenForNameParams): boolean {
    this.mode = { indent: params.indent, kind: 'name' };
    return this.openFromCommand({ editor: params.editor, file: params.file });
  }

  /**
   * Renders a suggestion.
   *
   * @param suggestion - The suggestion.
   * @param el - Where to render it.
   */
  public override renderSuggestion(suggestion: HeadingPropertySuggestion, el: HTMLElement): void {
    el.setText(suggestion.isNew ? `${suggestion.kind === 'name' ? 'Add property' : 'Use value'} "${suggestion.text}"` : suggestion.text);
  }

  /**
   * Writes the chosen name, then opens the value suggestions; or writes the chosen value.
   *
   * @param suggestion - The chosen suggestion.
   */
  public override selectSuggestion(suggestion: HeadingPropertySuggestion): void {
    const context = this.context;
    const mode = this.mode;
    this.close();
    if (!context) {
      return;
    }

    const { editor, end, file, start } = context;

    if (mode.kind === 'value') {
      editor.replaceRange(formatYamlValue(suggestion.text), start, end);
      return;
    }

    const name = formatYamlKey(suggestion.text);
    if (suggestion.isList) {
      const itemPrefix = `${mode.indent}${LIST_ITEM_PREFIX}`;
      editor.replaceRange(`${name}:\n${itemPrefix}`, start, end);
      editor.setCursor({ ch: itemPrefix.length, line: start.line + 1 });
    } else {
      const text = `${name}: `;
      editor.replaceRange(text, start, end);
      editor.setCursor({ ch: start.ch + text.length, line: start.line });
    }

    this.mode = { isList: suggestion.isList, kind: 'value', propertyName: suggestion.text };
    this.openFromCommand({ editor, file });
  }

  private isListProperty(name: string): boolean {
    const lowerName = name.toLowerCase();
    const widget = this.app.metadataTypeManager.getAssignedWidget(name)
      ?? Object.values(this.app.metadataCache.getAllPropertyInfos()).find((info) => info.name.toLowerCase() === lowerName)?.widget
      ?? '';
    return LIST_WIDGETS.has(widget);
  }
}

/**
 * Writes a property name as a YAML key, quoted only where YAML would read it as something else.
 *
 * @param name - The name.
 * @returns The key.
 */
export function formatYamlKey(name: string): string {
  return isReadBackAs(`${name}: x`, (value) => isRecord(value) && Object.keys(value).length === 1 && Object.hasOwn(value, name))
    ? name
    : quote(name);
}

/**
 * Writes a value as a YAML scalar, as plain text where YAML reads it back as that same text, number or boolean, and
 * quoted otherwise: a link such as `[[Note]]` would read as a nested list, `#tag` as a comment.
 *
 * @param value - The value, as the vault holds it.
 * @returns The scalar.
 */
export function formatYamlValue(value: string): string {
  return isReadBackAs(value, (parsed) => (typeof parsed === 'string' || typeof parsed === 'number' || typeof parsed === 'boolean') && String(parsed) === value)
    ? value
    : quote(value);
}

function isReadBackAs(yaml: string, isExpected: (value: unknown) => boolean): boolean {
  if (!yaml.trim() || yaml !== yaml.trim()) {
    return false;
  }

  try {
    return isExpected(parseYaml(yaml));
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function quote(text: string): string {
  return stringifyYaml(text).trimEnd();
}

function rankTexts(query: string, items: readonly RankedText[]): string[] {
  const unique = new Map<string, RankedText>();
  for (const item of items) {
    if (!unique.has(item.text)) {
      unique.set(item.text, item);
    }
  }

  // Ties keep this order, since the sort below is stable: the most used first, as the core property suggest lists them.
  const ordered = [...unique.values()].sort((a, b) => b.occurrences - a.occurrences || a.text.localeCompare(b.text));
  const trimmedQuery = query.trim();
  if (!trimmedQuery) {
    return ordered.map((item) => item.text);
  }

  const search = prepareFuzzySearch(trimmedQuery);
  const results: SearchResultWithText[] = [];
  for (const item of ordered) {
    const match = search(item.text);
    if (match) {
      results.push({ match, text: item.text });
    }
  }

  sortSearchResults(results);
  return results.map((result) => result.text);
}
