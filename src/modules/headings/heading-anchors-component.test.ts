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
  HeadingAnchorsComponent,
  isInFolder
} from './heading-anchors-component.ts';
import { readHeadingSnapshots } from './heading-snapshot.ts';
import { HeadingTimesIndex } from './heading-times-index.ts';

const NOW = 1_000_000;
const CONTENT = '# A\n\ntext';

describe('isInFolder', () => {
  it('should match a folder and its subfolders, the whole vault for /, and nothing for a blank entry', () => {
    expect(isInFolder('Notes/a.md', 'Notes')).toBe(true);
    expect(isInFolder('Notes/Sub/a.md', '/Notes/')).toBe(true);
    expect(isInFolder('Notes2/a.md', 'Notes')).toBe(false);
    expect(isInFolder('a.md', '/')).toBe(true);
    expect(isInFolder('a.md', ' ')).toBe(false);
  });
});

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

  async function flush(milliseconds: number): Promise<void> {
    vi.advanceTimersByTime(milliseconds);
    await waitForAllAsyncOperations();
    await vi.runOnlyPendingTimersAsync();
  }

  function recordNote(): TFile {
    const path = 'Alpha.md';
    const file = app.vault.createSync__(path, CONTENT);
    index.trackEmpty(path, 0);
    index.record({
      mtime: file.stat.mtime,
      path,
      snapshots: readHeadingSnapshots(CONTENT, [{ heading: 'A', level: 1, position: { end: { col: 3, line: 0, offset: 3 }, start: { col: 0, line: 0, offset: 0 } } }]),
      time: NOW
    });
    return file;
  }
});
