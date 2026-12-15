import type { PropertyInfo } from '@obsidian-typings/obsidian-public-latest';
import type {
  App as AppOriginal,
  Editor,
  EditorPosition,
  EditorSuggestContext
} from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { HeadingPropertySuggestion } from './heading-property-suggest.ts';

import {
  formatYamlKey,
  formatYamlValue,
  HeadingPropertySuggest
} from './heading-property-suggest.ts';

describe('formatYamlValue', () => {
  it('should keep a value plain where YAML reads it back unchanged', () => {
    expect(formatYamlValue('open')).toBe('open');
    expect(formatYamlValue('2026-12-01')).toBe('2026-12-01');
    expect(formatYamlValue('42')).toBe('42');
    expect(formatYamlValue('true')).toBe('true');
  });

  it('should quote a value YAML would read as something else', () => {
    for (const value of ['[[Note]]', '#tag', 'a: b', ' padded', '', '- item']) {
      expect(formatYamlValue(value)).not.toBe(value);
    }
    expect(formatYamlValue('[[Note]]')).toMatch(/^["']\[\[Note\]\]["']$/u);
  });
});

describe('formatYamlKey', () => {
  it('should quote only a name YAML would not read back as that key', () => {
    expect(formatYamlKey('status')).toBe('status');
    expect(formatYamlKey('due date')).toBe('due date');
    expect(formatYamlKey('a: b')).not.toBe('a: b');
    expect(formatYamlKey('#x')).not.toBe('#x');
  });
});

describe('HeadingPropertySuggest', () => {
  let suggest: HeadingPropertySuggest;
  let propertyInfos: Record<string, PropertyInfo>;
  let values: Record<string, string[]>;
  let assignedWidgets: Record<string, string>;
  let editor: Editor;
  let text: string[];
  let cursor: EditorPosition;
  let openFromCommand: ReturnType<typeof vi.fn<HeadingPropertySuggest['openFromCommand']>>;

  beforeEach(() => {
    const app = App.createConfigured__();
    propertyInfos = {
      due: { name: 'due', occurrences: 3, widget: 'date' },
      related: { name: 'related', occurrences: 2, widget: 'multitext' },
      status: { name: 'status', occurrences: 9, widget: 'text' }
    };
    values = { related: ['[[Release plan]]'], status: ['done', 'open'] };
    assignedWidgets = {};
    const appOriginal = castTo<AppOriginal>(app);
    appOriginal.metadataCache.getAllPropertyInfos = (): Record<string, PropertyInfo> => propertyInfos;
    appOriginal.metadataCache.getFrontmatterPropertyValuesForKey = (key: string): string[] => values[key] ?? [];
    appOriginal.metadataTypeManager = castTo<AppOriginal['metadataTypeManager']>({ getAssignedWidget: (propertyName: string): null | string => assignedWidgets[propertyName] ?? null });
    suggest = new HeadingPropertySuggest(appOriginal);
    openFromCommand = vi.fn<HeadingPropertySuggest['openFromCommand']>(() => true);
    suggest.openFromCommand = openFromCommand;

    text = ['```advanced-metadata-cache', '', '```'];
    cursor = { ch: 0, line: 1 };
    editor = castTo<Editor>({
      getCursor: (): EditorPosition => cursor,
      replaceRange: (replacement: string, from: EditorPosition, end: EditorPosition = from): void => {
        const before = (text[from.line] ?? '').slice(0, from.ch);
        const after = (text[end.line] ?? '').slice(end.ch);
        text.splice(from.line, end.line - from.line + 1, ...`${before}${replacement}${after}`.split('\n'));
      },
      setCursor: (position: EditorPosition): void => {
        cursor = position;
      }
    });
  });

  it('should open for a name at the cursor', () => {
    expect(suggest.openForName({ editor, file: null, indent: '' })).toBe(true);
    expect(openFromCommand).toHaveBeenCalledWith({ editor, file: null });
  });

  it('should suggest names by match, then by how many notes use them, and offer the typed text as a new name', () => {
    suggest.openForName({ editor, file: null, indent: '' });

    expect(names('')).toEqual(['status', 'due', 'related']);
    expect(names('st')).toEqual(['status', 'st']);
    expect(names('STATUS')).toEqual(['status']);
    expect(suggest.getSuggestions(context('rel')).find((suggestion) => suggestion.text === 'related')?.isList).toBe(true);
  });

  it('should take an assigned list type over the inferred one', () => {
    assignedWidgets['status'] = 'tags';
    suggest.openForName({ editor, file: null, indent: '' });

    expect(suggest.getSuggestions(context('status'))[0]?.isList).toBe(true);
  });

  it('should write a chosen name and open the values of that property', () => {
    suggest.openForName({ editor, file: null, indent: '' });
    choose(name('status'), 'sta');

    expect(text).toEqual(['```advanced-metadata-cache', 'status: ', '```']);
    expect(cursor).toEqual({ ch: 8, line: 1 });
    expect(openFromCommand).toHaveBeenCalledTimes(2);
    expect(suggest.getSuggestions(context('op')).map((suggestion) => suggestion.text)).toEqual(['open', 'op']);
  });

  it('should write a list property as a list item under its name, and quote a link value', () => {
    suggest.openForName({ editor, file: null, indent: '  ' });
    text = ['  ```advanced-metadata-cache', '  ', '  ```'];
    cursor = { ch: 2, line: 1 };
    choose(name('related'), '', { ch: 2, line: 1 });

    expect(text).toEqual(['  ```advanced-metadata-cache', '  related:', '    - ', '  ```']);
    expect(cursor).toEqual({ ch: 6, line: 2 });

    const [link] = suggest.getSuggestions(context(''));
    choose(link, '', { ch: 6, line: 2 });
    expect(text[2]).toMatch(/^ {4}- ["']\[\[Release plan\]\]["']$/u);
  });

  it('should list each value once', () => {
    values['status'] = ['open', 'done', 'open'];
    suggest.openForName({ editor, file: null, indent: '' });
    choose(name('status'), '');

    expect(suggest.getSuggestions(context('', { ch: 8, line: 1 })).map((suggestion) => suggestion.text)).toEqual(['done', 'open']);
  });

  it('should render a new name or value as one to add', () => {
    const el = document.createElement('div');
    suggest.renderSuggestion({ isList: false, isNew: true, kind: 'name', text: 'owner' }, el);
    expect(el.textContent).toBe('Add property "owner"');
    suggest.renderSuggestion({ isList: false, isNew: true, kind: 'value', text: 'later' }, el);
    expect(el.textContent).toBe('Use value "later"');
    suggest.renderSuggestion({ isList: false, isNew: false, kind: 'value', text: 'open' }, el);
    expect(el.textContent).toBe('open');
  });

  it('should write nothing without a context', () => {
    suggest.context = null;
    suggest.selectSuggestion({ isList: false, isNew: false, kind: 'name', text: 'status' });
    expect(text).toEqual(['```advanced-metadata-cache', '', '```']);
  });

  function choose(suggestion: HeadingPropertySuggestion | null | undefined, query: string, start?: EditorPosition): void {
    if (!suggestion) {
      throw new Error('No suggestion');
    }
    start ??= { ch: 0, line: 1 };
    text[start.line] = (text[start.line] ?? '').slice(0, start.ch) + query;
    suggest.context = context(query, start);
    suggest.selectSuggestion(suggestion);
  }

  function context(query: string, start?: EditorPosition): EditorSuggestContext {
    start ??= { ch: 0, line: 1 };
    return castTo<EditorSuggestContext>({ editor, end: { ch: start.ch + query.length, line: start.line }, file: null, query, start });
  }

  function name(nameText: string): HeadingPropertySuggestion | null {
    return suggest.getSuggestions(context(nameText)).find((suggestion) => suggestion.text === nameText) ?? null;
  }

  function names(query: string): string[] {
    return suggest.getSuggestions(context(query)).map((suggestion) => suggestion.text);
  }
});
