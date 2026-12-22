import type {
  App as AppOriginal,
  TFile
} from 'obsidian';

import { FILE_SYSTEM_TIMEOUT_MESSAGE } from '@mnaoumov/obsidian-lib/file-system-timeout';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import {
  NoteReaderComponent,
  SKIPPED_NOTES_DELAY_IN_MILLISECONDS
} from './note-reader-component.ts';

describe('NoteReaderComponent', () => {
  let app: App;
  let alpha: TFile;
  let bravo: TFile;
  let handledPaths: string[];
  let reader: NoteReaderComponent;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    app = App.createConfigured__();
    alpha = castTo<TFile>(app.vault.createSync__('Alpha.md', 'alpha'));
    bravo = castTo<TFile>(app.vault.createSync__('Bravo.md', 'bravo'));
    handledPaths = [];
    reader = new NoteReaderComponent({
      app: castTo<AppOriginal>(app),
      handleSkippedNote: (file): void => {
        handledPaths.push(file.path);
      }
    });
    reader.load();
  });

  afterEach(() => {
    reader.unload();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function readWhileBusy(file: TFile): Promise<null | string> {
    const reading = reader.read(file);
    await vi.advanceTimersByTimeAsync(SKIPPED_NOTES_DELAY_IN_MILLISECONDS / 4);
    return await reading;
  }

  it('should read a note, retrying a read that timed out', async () => {
    vi.spyOn(app.vault, 'cachedRead').mockRejectedValueOnce(new Error(FILE_SYSTEM_TIMEOUT_MESSAGE));

    expect(await readWhileBusy(alpha)).toBe('alpha');
    await vi.advanceTimersByTimeAsync(SKIPPED_NOTES_DELAY_IN_MILLISECONDS);
    expect(handledPaths).toEqual([]);
  });

  it('should skip the notes that keep timing out, and hand back those still in the vault a minute later', async () => {
    vi.spyOn(app.vault, 'cachedRead').mockRejectedValue(new Error(FILE_SYSTEM_TIMEOUT_MESSAGE));

    expect(await readWhileBusy(alpha)).toBeNull();
    expect(await readWhileBusy(bravo)).toBeNull();
    await castTo<AppOriginal>(app).vault.delete(bravo);
    expect(handledPaths).toEqual([]);

    await vi.advanceTimersByTimeAsync(SKIPPED_NOTES_DELAY_IN_MILLISECONDS);
    expect(handledPaths).toEqual(['Alpha.md']);
  });

  it('should report any other failure', async () => {
    vi.spyOn(app.vault, 'cachedRead').mockRejectedValue(new Error('disk full'));

    await expect(reader.read(alpha)).rejects.toThrow('disk full');
  });

  it('should hand nothing back once unloaded, before or after the note was skipped', async () => {
    vi.spyOn(app.vault, 'cachedRead').mockRejectedValue(new Error(FILE_SYSTEM_TIMEOUT_MESSAGE));

    await readWhileBusy(alpha);
    reader.unload();
    await readWhileBusy(bravo);
    await vi.advanceTimersByTimeAsync(SKIPPED_NOTES_DELAY_IN_MILLISECONDS);

    expect(handledPaths).toEqual([]);
  });
});
