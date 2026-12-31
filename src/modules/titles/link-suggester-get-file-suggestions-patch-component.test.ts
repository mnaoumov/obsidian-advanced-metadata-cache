import type { App as AppOriginal } from 'obsidian';

import { noopAsync } from '@mnaoumov/typescript-lib/function';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it
} from 'vitest';

import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';

import { PluginSettings } from '../../plugin-settings.ts';
import { LinkSuggesterGetFileSuggestionsPatchComponent } from './link-suggester-get-file-suggestions-patch-component.ts';
import { TitleIndex } from './title-index.ts';

interface EditorSuggestHolder {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The test assigns the mock member.
  editorSuggest: unknown;
}

interface IsUserIgnoredHolder {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- The test assigns the mock member.
  isUserIgnored: unknown;
}

const CORE_ITEM = { path: 'Unwritten note', score: -1, type: 'linktext' };
const RUNNER = { isCancelled: (): boolean => false };
const PERSON = '---\nlastName: Smith\nfirstName: Alexander\n---\n';

/**
 * A stand-in for the manager behind Obsidian's `[[` suggester: it answers what Obsidian's would have found.
 */
class FakeSuggestManager {
  public async getFileSuggestions(_runner: unknown, _query: string): Promise<unknown[]> {
    await noopAsync();
    return [CORE_ITEM];
  }
}

describe('LinkSuggesterGetFileSuggestionsPatchComponent', () => {
  let app: App;
  let component: LinkSuggesterGetFileSuggestionsPatchComponent;
  let settings: PluginSettings;
  let suggestManager: FakeSuggestManager;

  beforeEach(() => {
    app = App.createConfigured__();
    suggestManager = new FakeSuggestManager();
    // The one that completes links is found by its manager, wherever it stands among the others.
    castTo<EditorSuggestHolder>(app.workspace).editorSuggest = { suggests: [{}, { suggestManager }] };
    castTo<IsUserIgnoredHolder>(app.metadataCache).isUserIgnored = (): boolean => false;

    settings = new PluginSettings();
    settings.isNamesModuleEnabled = true;
    settings.isTitlesModuleEnabled = true;
    settings.shouldOfferTitlesInLinkSuggestions = true;
    settings.titleNamePatterns = [['firstName', 'lastName']];
    settings.commonAliases = [['Alexander', 'Sasha']];

    const pluginSettingsComponent = strictProxy<PluginSettingsComponent>({ settings });
    component = new LinkSuggesterGetFileSuggestionsPatchComponent({
      app: castTo<AppOriginal>(app),
      pluginSettingsComponent,
      titleIndex: new TitleIndex({ app: castTo<AppOriginal>(app), pluginSettingsComponent })
    });
    app.vault.createSync__('Smith Alexander.md', PERSON);
  });

  afterEach(() => {
    // The patch sits on the shared prototype, so a test that leaves it in would answer for the next one.
    component.unload();
  });

  it('should add a note found by a common alias after what Obsidian found, as an alias of its path', async () => {
    component.load();

    expect(await suggestManager.getFileSuggestions(RUNNER, 'Sasha')).toEqual([
      CORE_ITEM,
      {
        alias: 'Sasha Smith',
        downranked: false,
        file: expect.objectContaining({ path: 'Smith Alexander.md' }) as unknown,
        matches: expect.any(Array) as unknown,
        path: 'Smith Alexander',
        score: expect.any(Number) as unknown,
        type: 'alias'
      }
    ]);
  });

  it('should leave the empty query to Obsidian, which lists the recent files', async () => {
    component.load();

    expect(await suggestManager.getFileSuggestions(RUNNER, ' ')).toEqual([CORE_ITEM]);
  });

  it('should add nothing to a search that the next key press cancelled', async () => {
    component.load();

    expect(await suggestManager.getFileSuggestions({ isCancelled: () => true }, 'Sasha')).toEqual([CORE_ITEM]);
  });

  it('should offer nothing unless titles are offered in the autocomplete', async () => {
    component.load();
    settings.shouldOfferTitlesInLinkSuggestions = false;
    expect(await suggestManager.getFileSuggestions(RUNNER, 'Sasha')).toEqual([CORE_ITEM]);

    settings.shouldOfferTitlesInLinkSuggestions = true;
    settings.isNamesModuleEnabled = false;
    expect(await suggestManager.getFileSuggestions(RUNNER, 'Sasha')).toEqual([CORE_ITEM]);
  });

  it('should take the names away when the component unloads', async () => {
    component.load();
    component.unload();

    expect(await suggestManager.getFileSuggestions(RUNNER, 'Sasha')).toEqual([CORE_ITEM]);
  });

  it('should install nothing when no suggester completes links', async () => {
    castTo<EditorSuggestHolder>(app.workspace).editorSuggest = { suggests: [{}] };
    component.load();

    expect(await suggestManager.getFileSuggestions(RUNNER, 'Sasha')).toEqual([CORE_ITEM]);
  });
});
