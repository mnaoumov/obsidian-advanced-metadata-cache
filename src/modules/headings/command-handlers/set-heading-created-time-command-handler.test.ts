import type {
  App as AppOriginal,
  Editor,
  MarkdownFileInfo,
  TFile
} from 'obsidian';

import { noopAsync } from '@mnaoumov/typescript-lib/function';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { waitForAllAsyncOperations } from '@mnaoumov/typescript-test-toolkit/async-operation-tracking';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { PluginSettingsComponent } from '../../../plugin-settings-component.ts';
import type { HeadingSnapshot } from '../heading-snapshot.ts';
import type { CreatedTimePromptParams } from './set-heading-created-time-command-handler.ts';

import { PluginSettings } from '../../../plugin-settings.ts';
import { formatCreatedTime } from '../heading-created-time.ts';
import { HeadingTimesIndex } from '../heading-times-index.ts';
import {
  SetHeadingCreatedTimeCommandHandler,
  validateCreatedTime
} from './set-heading-created-time-command-handler.ts';

const promptMock = vi.hoisted(() => vi.fn<(params: unknown) => Promise<null | string>>());

vi.mock('@mnaoumov/obsidian-lib/modals/prompt', () => ({ prompt: promptMock }));

const NOTE_PATH = 'A.md';
const NOW = new Date(2026, 11, 10, 12, 0).getTime();
const RECORDED = new Date(2026, 11, 1, 10, 30, 15).getTime();

describe('SetHeadingCreatedTimeCommandHandler', () => {
  let index: HeadingTimesIndex;
  let promptCreatedTime: ReturnType<typeof vi.fn<(params: CreatedTimePromptParams) => Promise<null | string>>>;
  let requestSave: ReturnType<typeof vi.fn<() => void>>;
  let handler: SetHeadingCreatedTimeCommandHandler;
  let frontmatter: Record<string, unknown> | undefined;
  let processFrontMatter: ReturnType<typeof vi.fn<(file: TFile, updateProperties: (properties: Record<string, unknown>) => void) => Promise<void>>>;

  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    const app = App.createConfigured__();
    const settings = new PluginSettings();
    settings.isHeadingsModuleEnabled = true;
    index = new HeadingTimesIndex({
      app: castTo<AppOriginal>(app),
      getDataFilePath: (): string => 'heading-times.json',
      pluginSettingsComponent: strictProxy<PluginSettingsComponent>({ settings })
    });
    // `One` was there before tracking began; `Two` was added while watched, at RECORDED.
    index.record({ mtime: 1, path: NOTE_PATH, snapshots: [snapshot('One', 2)], time: 1 });
    index.record({ mtime: 2, path: NOTE_PATH, snapshots: [snapshot('One', 2), snapshot('Two', 6)], time: RECORDED });
    promptCreatedTime = vi.fn<(params: CreatedTimePromptParams) => Promise<null | string>>();
    requestSave = vi.fn<() => void>();
    frontmatter = undefined;
    processFrontMatter = vi.fn<(file: TFile, updateProperties: (properties: Record<string, unknown>) => void) => Promise<void>>((_file, updateProperties) => {
      if (frontmatter) {
        updateProperties(frontmatter);
      }
      return noopAsync();
    });
    const handlerApp = strictProxy<AppOriginal>({
      fileManager: { processFrontMatter },
      metadataCache: { getFileCache: () => frontmatter ? { frontmatter } : null }
    });
    handler = new SetHeadingCreatedTimeCommandHandler({ app: handlerApp, headingTimesIndex: index, promptCreatedTime, requestSave });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should be named for the palette', () => {
    const command = handler.buildCommand();

    expect(command.id).toBe('set-heading-created-time');
    expect(command.name).toBe('Set created time of the heading at the cursor');
  });

  it('should be available only under a heading of a tracked note', () => {
    expect(isAvailableAt(3)).toBe(true);
    expect(isAvailableAt(0)).toBe(false);
    expect(isAvailableAt(3, 'Untracked.md')).toBe(false);
  });

  it('should fill an unknown created time of the heading at the cursor, prompting with an empty value', async () => {
    promptCreatedTime.mockResolvedValue('2020-05-01 08:15');

    await run(4);

    expect(promptCreatedTime).toHaveBeenCalledWith(expect.objectContaining({ defaultValue: '', headingText: 'One' }));
    expect(index.get(NOTE_PATH)?.headings[0]?.created).toBe(new Date(2020, 4, 1, 8, 15).getTime());
    expect(requestSave).toHaveBeenCalledOnce();
  });

  it('should prefill the recorded time and move it earlier', async () => {
    promptCreatedTime.mockResolvedValue('2026-11-20');

    await run(7);

    expect(promptCreatedTime).toHaveBeenCalledWith(expect.objectContaining({ defaultValue: '2026-12-01 10:30', headingText: 'Two' }));
    expect(index.get(NOTE_PATH)?.headings[1]?.created).toBe(new Date(2026, 10, 20).getTime());
  });

  it('should not move the recorded time by its seconds when the prefill is accepted as it stands', async () => {
    promptCreatedTime.mockResolvedValue('2026-12-01 10:30');

    await run(7);

    expect(index.get(NOTE_PATH)?.headings[1]?.created).toBe(RECORDED);
    expect(requestSave).not.toHaveBeenCalled();
  });

  it('should write nothing when the prompt is cancelled', async () => {
    promptCreatedTime.mockResolvedValue(null);

    await run(4);

    expect(index.get(NOTE_PATH)?.headings[0]?.created).toBeNull();
    expect(requestSave).not.toHaveBeenCalled();
  });

  it('should validate against the heading the prompt was opened for', async () => {
    promptCreatedTime.mockResolvedValue(null);

    await run(7);

    const validate = promptCreatedTime.mock.calls[0]?.[0].validate;
    expect(validate?.('2026-12-02')).toMatch(/only be moved earlier/);
    expect(validate?.('2026-11-02')).toBeNull();
  });

  it('should leave the note alone when its properties carry no created time for the heading', async () => {
    frontmatter = { 'advanced-metadata-cache': { headings: { other: { created: '2026-01-01T00:00:00' } } } };
    promptCreatedTime.mockResolvedValue('2020-05-01 08:15');

    await run(4);

    expect(processFrontMatter).not.toHaveBeenCalled();
  });

  it('should update a created time the note already carries for the heading, since that one wins at every parse', async () => {
    const id = index.get(NOTE_PATH)?.headings[1]?.id ?? '';
    frontmatter = { 'advanced-metadata-cache': { headings: { [id]: { created: '2026-12-01T10:30:15', note: 'kept' } } } };
    promptCreatedTime.mockResolvedValue('2026-11-20 09:05');

    await run(7);

    expect(processFrontMatter).toHaveBeenCalledOnce();
    expect(frontmatter).toEqual({ 'advanced-metadata-cache': { headings: { [id]: { created: '2026-11-20T09:05:00', note: 'kept' } } } });
  });

  it('should leave the properties alone when the entry is no longer a mapping by the time they are written', async () => {
    const id = index.get(NOTE_PATH)?.headings[1]?.id ?? '';
    frontmatter = { 'advanced-metadata-cache': { headings: { [id]: { created: '2026-12-01T10:30:15' } } } };
    const written = { 'advanced-metadata-cache': { headings: { [id]: ['2026-12-01T10:30:15'] } } };
    processFrontMatter.mockImplementation((_file, updateProperties) => {
      updateProperties(written);
      return noopAsync();
    });
    promptCreatedTime.mockResolvedValue('2026-11-20 09:05');

    await run(7);

    expect(processFrontMatter).toHaveBeenCalledOnce();
    expect(written).toEqual({ 'advanced-metadata-cache': { headings: { [id]: ['2026-12-01T10:30:15'] } } });
  });

  it('should not write the note when the set changed nothing', async () => {
    const id = index.get(NOTE_PATH)?.headings[1]?.id ?? '';
    frontmatter = { 'advanced-metadata-cache': { headings: { [id]: { created: '2026-12-01T10:30:15' } } } };
    promptCreatedTime.mockResolvedValue('2026-12-01 10:30');

    await run(7);

    expect(processFrontMatter).not.toHaveBeenCalled();
  });

  it('should do nothing when the cursor left the heading before the command ran', async () => {
    const getCursor = vi.fn<Editor['getCursor']>().mockReturnValueOnce({ ch: 0, line: 4 }).mockReturnValue({ ch: 0, line: 0 });

    handler.buildCommand().editorCheckCallback?.(false, strictProxy<Editor>({ getCursor }), contextFor(NOTE_PATH));
    await waitForAllAsyncOperations();

    expect(promptCreatedTime).not.toHaveBeenCalled();
  });

  it('should write nothing for an unreadable or a later answer', async () => {
    promptCreatedTime.mockResolvedValueOnce('soon').mockResolvedValueOnce('2026-12-05');

    await run(7);
    await run(7);

    expect(index.get(NOTE_PATH)?.headings[1]?.created).toBe(RECORDED);
    expect(requestSave).not.toHaveBeenCalled();
  });

  it('should not be available in an editor with no file', () => {
    expect(handler.buildCommand().editorCheckCallback?.(true, editorAt(4), strictProxy<MarkdownFileInfo>({ file: null }))).toBe(false);
  });

  it('should read, prefill and refuse in the custom format when one is set', async () => {
    const formatHandler = new SetHeadingCreatedTimeCommandHandler({
      app: strictProxy<AppOriginal>({ metadataCache: { getFileCache: () => null } }),
      getCreatedTimeFormat: (): string => ' YYYY-MM-DD HH.mm.ss ',
      headingTimesIndex: index,
      promptCreatedTime,
      requestSave
    });
    promptCreatedTime.mockResolvedValue('2026-11-20 09.05.07');

    formatHandler.buildCommand().editorCheckCallback?.(false, editorAt(7), contextFor(NOTE_PATH));
    await waitForAllAsyncOperations();

    const params = promptCreatedTime.mock.calls[0]?.[0];
    expect(params?.defaultValue).toBe(formatCreatedTime(RECORDED, 'YYYY-MM-DD HH.mm.ss'));
    expect(params?.placeholder).toBe('YYYY-MM-DD HH.mm.ss');
    expect(params?.validate('soon')).toMatch(/YYYY-MM-DD HH\.mm\.ss/);
    expect(index.get(NOTE_PATH)?.headings[1]?.created).toBe(new Date(2026, 10, 20, 9, 5, 7).getTime());
    expect(requestSave).toHaveBeenCalledOnce();
  });

  it('should ask in a prompt modal when no prompt is given', async () => {
    promptMock.mockResolvedValue(null);
    const defaultHandler = new SetHeadingCreatedTimeCommandHandler({
      app: strictProxy<AppOriginal>({}),
      headingTimesIndex: index,
      requestSave
    });

    defaultHandler.buildCommand().editorCheckCallback?.(false, editorAt(7), contextFor(NOTE_PATH));
    await waitForAllAsyncOperations();

    expect(promptMock).toHaveBeenCalledWith(expect.objectContaining({
      defaultValue: '2026-12-01 10:30',
      placeholder: 'YYYY-MM-DD HH:mm',
      title: 'Created time of "Two"'
    }));
    expect(requestSave).not.toHaveBeenCalled();
  });

  function isAvailableAt(line: number, path = NOTE_PATH): boolean {
    return handler.buildCommand().editorCheckCallback?.(true, editorAt(line), contextFor(path)) === true;
  }

  async function run(line: number): Promise<void> {
    handler.buildCommand().editorCheckCallback?.(false, editorAt(line), contextFor(NOTE_PATH));
    await waitForAllAsyncOperations();
  }
});

describe('validateCreatedTime', () => {
  it('should accept a past time when nothing is recorded, and an earlier one when something is', () => {
    expect(validateCreatedTime({ created: null, now: NOW, text: '2026-01-01' })).toBeNull();
    expect(validateCreatedTime({ created: RECORDED, now: NOW, text: '2026-11-30 23:59' })).toBeNull();
  });

  it('should explain an unreadable, a future and a later time', () => {
    expect(validateCreatedTime({ created: null, now: NOW, text: 'soon' })).toMatch(/YYYY-MM-DD/);
    expect(validateCreatedTime({ created: null, now: NOW, text: '2027-01-01' })).toMatch(/future/);
    expect(validateCreatedTime({ created: RECORDED, now: NOW, text: '2026-12-05' })).toMatch(/2026-12-01 10:30/);
  });

  it('should accept the custom format besides the built-in forms, and write the recorded time in it', () => {
    const format = 'YYYY-MM-DD HH.mm.ss';

    expect(validateCreatedTime({ created: null, format, now: NOW, text: '2026-01-01 08.15.00' })).toBeNull();
    expect(validateCreatedTime({ created: null, format, now: NOW, text: '2026-01-01 08:15' })).toBeNull();
    expect(validateCreatedTime({ created: RECORDED, format, now: NOW, text: '2026-12-05 00.00.00' })).toMatch(/2026-12-01 10\.30\.\d{2}/);
  });
});

function contextFor(path: string): MarkdownFileInfo {
  return strictProxy<MarkdownFileInfo>({ file: strictProxy<TFile>({ path }) });
}

function editorAt(line: number): Editor {
  return strictProxy<Editor>({ getCursor: () => ({ ch: 0, line }) });
}

function snapshot(text: string, line: number): HeadingSnapshot {
  return { bodyHash: `body-${text}`, level: 1, line, subtreeHash: `subtree-${text}`, text };
}
