import type {
  Editor,
  EditorPosition,
  MarkdownFileInfo
} from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type {
  HeadingPropertySuggest,
  HeadingPropertySuggestOpenForNameParams
} from '../heading-property-suggest.ts';

import { AddHeadingPropertyCommandHandler } from './add-heading-property-command-handler.ts';

interface ExecutableHandler {
  readonly executeEditor: (editor: Editor, context: MarkdownFileInfo) => Promise<void>;
}

describe('AddHeadingPropertyCommandHandler', () => {
  let openForName: ReturnType<typeof vi.fn<(params: HeadingPropertySuggestOpenForNameParams) => boolean>>;
  let handler: AddHeadingPropertyCommandHandler;
  let text: string;
  let cursor: EditorPosition;
  let editor: Editor;
  const context = castTo<MarkdownFileInfo>({ file: null });

  beforeEach(() => {
    openForName = vi.fn<(params: HeadingPropertySuggestOpenForNameParams) => boolean>(() => true);
    handler = new AddHeadingPropertyCommandHandler(castTo<HeadingPropertySuggest>({ openForName }));
    text = '';
    cursor = { ch: 0, line: 0 };
    editor = castTo<Editor>({
      getCursor: (): EditorPosition => cursor,
      getValue: (): string => text,
      replaceRange: (replacement: string, from: EditorPosition): void => {
        const lines = text.split('\n');
        const offset = lines.slice(0, from.line).reduce((sum, line) => sum + line.length + 1, 0) + from.ch;
        text = text.slice(0, offset) + replacement + text.slice(offset);
      },
      setCursor: (position: EditorPosition): void => {
        cursor = position;
      }
    });
  });

  it('should be named for the palette', () => {
    const command = handler.buildCommand();

    expect(command.id).toBe('add-heading-property');
    expect(command.name).toBe('Add heading property');
  });

  it('should be available only under a heading', () => {
    text = 'intro\n# Tasks\nBody';

    expect(isAvailableAt(0)).toBe(false);
    expect(isAvailableAt(2)).toBe(true);
  });

  it('should create the fence, put the cursor in it and open the name suggestions', async () => {
    text = '# Tasks\nBody';
    cursor = { ch: 2, line: 1 };

    await run();

    expect(text).toBe('# Tasks\n\n```advanced-metadata-cache\n\n```\n\nBody');
    expect(cursor).toEqual({ ch: 0, line: 3 });
    expect(openForName).toHaveBeenCalledWith({ editor, file: null, indent: '' });
  });

  it('should type on the empty last line of the fence without inserting', async () => {
    text = '# Tasks\n```advanced-metadata-cache\n\n```';
    cursor = { ch: 0, line: 0 };

    await run();

    expect(text).toBe('# Tasks\n```advanced-metadata-cache\n\n```');
    expect(cursor).toEqual({ ch: 0, line: 2 });
  });

  it('should do nothing under no heading', async () => {
    text = 'intro';

    await run();

    expect(openForName).not.toHaveBeenCalled();
  });

  function isAvailableAt(line: number): boolean {
    cursor = { ch: 0, line };
    return handler.buildCommand().editorCheckCallback?.(true, editor, context) === true;
  }

  async function run(): Promise<void> {
    await castTo<ExecutableHandler>(handler).executeEditor(editor, context);
  }
});
