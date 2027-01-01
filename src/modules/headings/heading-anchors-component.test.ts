import type { App as AppOriginal } from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { waitForAllAsyncOperations } from '@mnaoumov/typescript-test-toolkit/async-operation-tracking';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { MarkdownView } from 'obsidian';
import {
  App,
  TFile
} from 'obsidian-test-mocks/obsidian';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';

import { PluginSettings } from '../../plugin-settings.ts';
import {
  HEADING_ANCHORS_CHECK_INTERVAL_IN_MILLISECONDS,
  HEADING_ANCHORS_QUIET_IN_MILLISECONDS,
  HeadingAnchorsComponent
} from './heading-anchors-component.ts';
import { readHeadingSnapshots } from './heading-snapshot.ts';
import { HeadingTimesIndex } from './heading-times-index.ts';

const NOW = 1_000_000;
const CONTENT = '# A\n\ntext';
const HEADING = { heading: 'A', level: 1, position: { end: { col: 3, line: 0, offset: 3 }, start: { col: 0, line: 0, offset: 0 } } };

describe('HeadingAnchorsComponent', () => {
  let app: App;
  let component: HeadingAnchorsComponent;
  let index: HeadingTimesIndex;
  let settings: PluginSettings;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    app = App.createConfigured__();
    settings = new PluginSettings();
    settings.isHeadingsModuleEnabled = true;
    const pluginSettingsComponent = strictProxy<PluginSettingsComponent>({ settings });
    index = new HeadingTimesIndex({ app: castTo<AppOriginal>(app), getDataFilePath: (): string => 'heading-times.json', pluginSettingsComponent });
    component = new HeadingAnchorsComponent({ app: castTo<AppOriginal>(app), headingTimesIndex: index, pluginSettingsComponent });
    component.load();
  });

  afterEach(() => {
    component.unload();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('should write nothing into a note that is not opted in', async () => {
    const file = recordNote();
    component.queue({ content: CONTENT, file: file.asOriginalType2__(), frontmatter: undefined, time: NOW });

    await flush(HEADING_ANCHORS_CHECK_INTERVAL_IN_MILLISECONDS);

    expect(await app.vault.read(file)).toBe(CONTENT);
  });

  it('should write the anchor and the created time into a note of an opted-in folder', async () => {
    settings.headingAnchorFolders = ['/'];
    const file = recordNote();
    const id = index.get('Alpha.md')?.headings[0]?.id ?? '';
    const processFrontMatter = vi.spyOn(app.fileManager, 'processFrontMatter');
    component.queue({ content: CONTENT, file: file.asOriginalType2__(), frontmatter: undefined, time: NOW });

    await flush(HEADING_ANCHORS_CHECK_INTERVAL_IN_MILLISECONDS);

    expect(await app.vault.read(file)).toContain(`# A\n\n^${id}\n\ntext`);
    expect(processFrontMatter).toHaveBeenCalledOnce();
  });

  it('should write a note opted in by its own property, wherever it is', async () => {
    const file = recordNote();
    component.queue({ content: CONTENT, file: file.asOriginalType2__(), frontmatter: { 'advanced-metadata-cache': { headings: null } }, time: NOW });

    await flush(HEADING_ANCHORS_CHECK_INTERVAL_IN_MILLISECONDS);

    expect(await app.vault.read(file)).toMatch(/\^[a-z]+-[a-z]+/);
  });

  it('should not write over text that changed since the parse was recorded', async () => {
    settings.headingAnchorFolders = ['/'];
    const file = recordNote();
    component.queue({ content: CONTENT, file: file.asOriginalType2__(), frontmatter: undefined, time: NOW });
    await app.vault.modify(file, `${CONTENT}\nmore`);

    await flush(HEADING_ANCHORS_CHECK_INTERVAL_IN_MILLISECONDS);

    expect(await app.vault.read(file)).toBe(`${CONTENT}\nmore`);
  });

  it('should wait for a quiet period while the note is open in an editor', async () => {
    settings.headingAnchorFolders = ['/'];
    const file = recordNote();
    const view = castTo<MarkdownView>(Object.create(MarkdownView.prototype));
    Object.assign(view, { file, getMode: (): string => 'source' });
    vi.spyOn(app.workspace, 'getLeavesOfType').mockReturnValue(castTo([{ view }]));
    component.queue({ content: CONTENT, file: file.asOriginalType2__(), frontmatter: undefined, time: NOW });

    await flush(HEADING_ANCHORS_CHECK_INTERVAL_IN_MILLISECONDS);
    expect(await app.vault.read(file)).toBe(CONTENT);

    await flush(HEADING_ANCHORS_QUIET_IN_MILLISECONDS);
    expect(await app.vault.read(file)).not.toBe(CONTENT);
  });

  it('should write nothing once the note or its record is gone', async () => {
    settings.headingAnchorFolders = ['/'];
    const file = recordNote();
    component.queue({ content: CONTENT, file: file.asOriginalType2__(), frontmatter: undefined, time: NOW });
    index.delete('Alpha.md');
    const other = recordNote('Beta.md');
    component.queue({ content: CONTENT, file: other.asOriginalType2__(), frontmatter: undefined, time: NOW });
    await app.vault.delete(other);
    const processFrontMatter = vi.spyOn(app.fileManager, 'processFrontMatter');

    await flush(HEADING_ANCHORS_CHECK_INTERVAL_IN_MILLISECONDS);

    expect(await app.vault.read(file)).toBe(CONTENT);
    expect(processFrontMatter).not.toHaveBeenCalled();
  });

  it('should not write an opted-in note that has nothing to write', async () => {
    settings.headingAnchorFolders = ['/'];
    const content = 'text';
    const file = app.vault.createSync__('Plain.md', content);
    index.trackCreated('Plain.md', 0);
    index.record({ mtime: file.stat.mtime, path: 'Plain.md', snapshots: [], time: NOW });
    const processFrontMatter = vi.spyOn(app.fileManager, 'processFrontMatter');
    const process = vi.spyOn(app.vault, 'process');

    component.queue({ content, file: file.asOriginalType2__(), frontmatter: undefined, time: NOW });
    await flush(HEADING_ANCHORS_CHECK_INTERVAL_IN_MILLISECONDS);

    expect(process).not.toHaveBeenCalled();
    expect(processFrontMatter).not.toHaveBeenCalled();
  });

  it('should keep the other keys of the plugin property when writing the created times', async () => {
    settings.headingAnchorFolders = ['/'];
    const content = '---\nadvanced-metadata-cache:\n  other: 1\n---\n# A\n\ntext';
    const file = recordNote('Alpha.md', content, 4);
    component.queue({ content, file: file.asOriginalType2__(), frontmatter: undefined, time: NOW });

    await flush(HEADING_ANCHORS_CHECK_INTERVAL_IN_MILLISECONDS);

    expect(await app.vault.read(file)).toMatch(/advanced-metadata-cache:\n {2}other: 1\n {2}headings:/);
  });

  it('should write only the created times into a note whose anchor is already in place', async () => {
    settings.headingAnchorFolders = ['/'];
    const file = recordNote();
    const id = index.get('Alpha.md')?.headings[0]?.id ?? '';
    const content = `# A\n\n^${id}\n\ntext`;
    await app.vault.modify(file, content);
    const process = vi.spyOn(app.vault, 'process');
    component.queue({ content, file: file.asOriginalType2__(), frontmatter: undefined, time: NOW });

    await flush(HEADING_ANCHORS_CHECK_INTERVAL_IN_MILLISECONDS);

    expect(process).not.toHaveBeenCalled();
    expect(await app.vault.read(file)).toContain(`headings:\n    ${id}:\n      created:`);
  });

  it('should write only the anchor for a heading whose created time is not known', async () => {
    settings.headingAnchorFolders = ['/'];
    const file = app.vault.createSync__('Alpha.md', CONTENT);
    index.record({ mtime: file.stat.mtime, path: 'Alpha.md', snapshots: readHeadingSnapshots(CONTENT, [HEADING]), time: NOW });
    const processFrontMatter = vi.spyOn(app.fileManager, 'processFrontMatter');
    component.queue({ content: CONTENT, file: file.asOriginalType2__(), frontmatter: undefined, time: NOW });

    await flush(HEADING_ANCHORS_CHECK_INTERVAL_IN_MILLISECONDS);

    expect(await app.vault.read(file)).toMatch(/^# A\n\n\^[a-z]+-[a-z]+\n\ntext$/);
    expect(processFrontMatter).not.toHaveBeenCalled();
  });

  it('should not write the created times once unloaded while the anchor was being written', async () => {
    settings.headingAnchorFolders = ['/'];
    const file = recordNote();
    const originalProcess = app.vault.process.bind(app.vault);
    vi.spyOn(app.vault, 'process').mockImplementation(async (...processArguments) => {
      component.unload();
      return await originalProcess(...processArguments);
    });
    const processFrontMatter = vi.spyOn(app.fileManager, 'processFrontMatter');
    component.queue({ content: CONTENT, file: file.asOriginalType2__(), frontmatter: undefined, time: NOW });

    await flush(HEADING_ANCHORS_CHECK_INTERVAL_IN_MILLISECONDS);

    expect(await app.vault.read(file)).not.toBe(CONTENT);
    expect(processFrontMatter).not.toHaveBeenCalled();
  });

  it('should keep a note queued while the saved index loads, and write it once the load ends', async () => {
    settings.headingAnchorFolders = ['/'];
    const loadPromise = index.load();
    const file = recordNote();
    component.queue({ content: CONTENT, file: file.asOriginalType2__(), frontmatter: undefined, time: NOW });

    vi.advanceTimersByTime(HEADING_ANCHORS_CHECK_INTERVAL_IN_MILLISECONDS);
    await loadPromise;
    await waitForAllAsyncOperations();
    expect(await app.vault.read(file)).toBe(CONTENT);

    await flush(HEADING_ANCHORS_CHECK_INTERVAL_IN_MILLISECONDS);
    expect(await app.vault.read(file)).not.toBe(CONTENT);
  });

  async function flush(milliseconds: number): Promise<void> {
    vi.advanceTimersByTime(milliseconds);
    await waitForAllAsyncOperations();
    await vi.runOnlyPendingTimersAsync();
  }

  function recordNote(path = 'Alpha.md', content = CONTENT, headingLine = 0): TFile {
    const file = app.vault.createSync__(path, content);
    index.trackCreated(path, 0);
    const offset = content.split('\n').slice(0, headingLine).join('\n').length + (headingLine === 0 ? 0 : 1);
    index.record({
      mtime: file.stat.mtime,
      path,
      snapshots: readHeadingSnapshots(content, [{
        heading: 'A',
        level: 1,
        position: { end: { col: 3, line: headingLine, offset: offset + 3 }, start: { col: 0, line: headingLine, offset } }
      }]),
      time: NOW
    });
    return file;
  }
});
