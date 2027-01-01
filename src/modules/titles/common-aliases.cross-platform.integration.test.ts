/**
 * @file
 *
 * Integration suite for the common aliases of the `Titles` module, against a real Obsidian:
 *
 * - The core Quick switcher and the core `[[` autocomplete find a person by a short form the note does not hold, once per
 *   person, and a short form that belongs to two names finds both people.
 * - A person whose own `aliases` hold the short form is listed above the ones found by a guess.
 * - A search by the last name lists no guess, and neither does an empty `[[`, nor a search by words on both sides of a
 *   long name, which Obsidian scores higher for the derived name, since its matched words are closer.
 * - A query typed letter by letter, and deleted the same way, lists at every step what it lists when asked from nothing.
 *   The matcher skips the names a shorter query missed, which rests on how Obsidian's own fuzzy search works.
 * - The guess is no name of the note: the API's titles and reverse lookup do not have it.
 * - The autocomplete offers none of it unless titles are offered there.
 *
 * Both searches score with Obsidian's own fuzzy matching, which the unit tests can only imitate.
 */

import type { FileSuggest } from '@obsidian-typings/obsidian-public-latest';
import type { EditorSuggestContext } from 'obsidian';

import { evalInObsidian } from 'obsidian-integration-testing';
import { getTemporaryVault } from 'obsidian-integration-testing/vitest-global-setup-plugin';
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it
} from 'vitest';

import { applyPluginSettings } from '../../../scripts/helpers/names-module.ts';

interface AdvancedMetadataCacheApi {
  readonly getPathsByName: (name: string) => null | string[];
  readonly getTitles: (pathOrFile: string) => string[];
}

/**
 * What the `[[` suggester answers, as this suite reads it.
 */
interface AutocompleteItem {
  readonly alias?: string;
  readonly path: string;
  readonly type: string;
}

interface CommonAliasesResult {
  readonly autocompleteByEmptyQuery: Entry[];
  readonly autocompleteByLastName: Entry[];
  readonly autocompleteByShortForm: Entry[];
  readonly error: null | string;
  readonly pathsByGuess: string[];
  readonly switcherByLastAndMiddleName: Entry[];
  readonly switcherByLastName: Entry[];
  readonly switcherByShortForm: Entry[];
  readonly titles: string[];

  /**
   * The queries that listed something else while typed than when asked from nothing.
   */
  readonly typedQueriesWithOtherAnswer: string[];
}

/**
 * An alias-shaped match, in the order it was listed.
 */
interface Entry {
  readonly alias: string;
  readonly path: string;
}

interface ObsidianLibStateBag {
  readonly pluginApiRegistry?: PluginApiRegistryWrapper;
}

interface PluginApiRecord {
  readonly api: AdvancedMetadataCacheApi;
  readonly isRevoked: boolean;
}

interface PluginApiRegistry {
  readonly records?: Record<string, PluginApiRecord[] | undefined>;
}

interface PluginApiRegistryHolder {
  readonly __obsidianLib?: ObsidianLibStateBag;
}

interface PluginApiRegistryWrapper {
  readonly value?: PluginApiRegistry;
}

const ALEXANDER_PATH = 'Alexander Zulubravo.md';
const ALEXANDRA_PATH = 'Alexandra Zulubravo.md';
const NICKNAMED_PATH = 'Peter Zulubravo.md';
const NOTES = [
  { content: '---\nfirstName: Alexander\nlastName: Zulubravo\n---\n', path: ALEXANDER_PATH },
  { content: '---\nfirstName: Alexandra\nlastName: Zulubravo\n---\n', path: ALEXANDRA_PATH },
  { content: '---\nfirstName: Peter\nlastName: Zulubravo\naliases:\n  - Quasha Zulubravo\n---\n', path: NICKNAMED_PATH }
];
// Typed in capitals, a query for this name changes a letter it already has: a sigma ending the word is not one inside it.
const GREEK_NAMED_NOTE = { content: '---\nfirstName: Αναστασία\nlastName: Quicksilver\n---\n', path: 'Greek named.md' };
const MIDDLE_NAMED_NOTE = { content: '---\nfirstName: Constantinople\nmiddleName: Wintergreen\nlastName: Quicksilver\n---\n', path: 'Middle named.md' };
const FRONTMATTER_WAIT_IN_MS = 10_000;
const POLL_IN_MS = 100;
const SCENARIO_TIMEOUT_IN_MS = 120_000;

describe('Common aliases', () => {
  beforeAll(async () => {
    const result = await applyPluginSettings({
      // `Quasha` is made up, so no other note of the shared vault matches it.
      commonAliases: [['Alexander', 'Alex', 'Quasha'], ['Alexandra', 'Quasha'], ['Constantinople', 'Quo']],
      isNamesModuleEnabled: true,
      isTitlesModuleEnabled: true,
      shouldOfferTitlesInLinkSuggestions: true,
      titleNamePatterns: [['lastName', 'firstName'], ['firstName', 'lastName'], ['lastName', 'firstName', 'middleName']]
    });
    expect(result.error).toBeNull();
  }, SCENARIO_TIMEOUT_IN_MS);

  afterAll(async () => {
    // The vault is shared with every other suite in this project.
    await applyPluginSettings({
      commonAliases: [],
      isNamesModuleEnabled: false,
      isTitlesModuleEnabled: false,
      shouldOfferTitlesInLinkSuggestions: false,
      titleNamePatterns: []
    });
  }, SCENARIO_TIMEOUT_IN_MS);

  it('finds each person once by a short form, below the person who is really called so', async () => {
    const result = await runScenario();

    expect(result.error).toBeNull();

    for (const entries of [result.switcherByShortForm, result.autocompleteByShortForm]) {
      expect(entries[0]).toEqual({ alias: 'Quasha Zulubravo', path: NICKNAMED_PATH });
      expect(sortByPath(entries.slice(1))).toEqual([
        { alias: 'Quasha Zulubravo', path: ALEXANDER_PATH },
        { alias: 'Quasha Zulubravo', path: ALEXANDRA_PATH }
      ]);
    }
  }, SCENARIO_TIMEOUT_IN_MS);

  it('lists no guess where what is written matches as well, and none for an empty link', async () => {
    const result = await runScenario();

    expect(result.error).toBeNull();
    // Each person is still found by the last name, by what is written; the short forms would only repeat them.
    expect(result.switcherByLastName.length).toBeGreaterThan(0);
    for (const entries of [result.switcherByLastName, result.autocompleteByLastName, result.autocompleteByEmptyQuery]) {
      expect(entries.filter((entry) => entry.path !== NICKNAMED_PATH && entry.alias.includes('Quasha'))).toEqual([]);
    }
  }, SCENARIO_TIMEOUT_IN_MS);

  it('lists no guess that only the shorter form between the matched words scores higher', async () => {
    const result = await runScenario();

    expect(result.error).toBeNull();
    expect(result.switcherByLastAndMiddleName).toEqual([{ alias: 'Quicksilver Constantinople Wintergreen', path: MIDDLE_NAMED_NOTE.path }]);
  }, SCENARIO_TIMEOUT_IN_MS);

  it('lists the same while a query is typed and deleted as when it is asked from nothing', async () => {
    const result = await runScenario();

    expect(result.error).toBeNull();
    expect(result.typedQueriesWithOtherAnswer).toEqual([]);
  }, SCENARIO_TIMEOUT_IN_MS);

  it('gives other plugins no guess as a name', async () => {
    const result = await runScenario();

    expect(result.error).toBeNull();
    expect(result.titles).toEqual(['Zulubravo Alexander', 'Alexander Zulubravo']);
    expect(result.pathsByGuess).toEqual([NICKNAMED_PATH]);
  }, SCENARIO_TIMEOUT_IN_MS);

  it('offers no guess in the autocomplete while titles are not offered there, and still finds in the switcher', async () => {
    const switchOff = await applyPluginSettings({ shouldOfferTitlesInLinkSuggestions: false });
    expect(switchOff.error).toBeNull();

    const result = await runScenario();

    expect(result.error).toBeNull();
    expect(result.autocompleteByShortForm).toEqual([{ alias: 'Quasha Zulubravo', path: NICKNAMED_PATH }]);
    expect(result.switcherByShortForm).toHaveLength(NOTES.length);
  }, SCENARIO_TIMEOUT_IN_MS);
});

/**
 * Creates the people when they are not there yet, and searches for them in both places.
 *
 * @returns What each search listed.
 */
async function runScenario(): Promise<CommonAliasesResult> {
  return evalInObsidian({
    async callback({
      ALEXANDER_PATH: alexanderPath,
      app,
      FRONTMATTER_WAIT_IN_MS: frontmatterWaitMs,
      lib: { waitUntil },
      NOTES: notes,
      POLL_IN_MS: pollMs
    }) {
      const empty: CommonAliasesResult = {
        autocompleteByEmptyQuery: [],
        autocompleteByLastName: [],
        autocompleteByShortForm: [],
        error: null,
        pathsByGuess: [],
        switcherByLastAndMiddleName: [],
        switcherByLastName: [],
        switcherByShortForm: [],
        titles: [],
        typedQueriesWithOtherAnswer: []
      };
      const records = (window as PluginApiRegistryHolder).__obsidianLib?.pluginApiRegistry?.value?.records;
      const api = (records?.['advanced-metadata-cache'] ?? []).find((record) => !record.isRevoked)?.api;

      if (!api) {
        return { ...empty, error: 'No live API record' };
      }

      /**
       * Asks the core link suggester what it lists after `[[`, as the editor does.
       *
       * @param query - What the user typed after the brackets.
       * @returns The alias-shaped items, in the listed order.
       */
      async function readAutocomplete(query: string): Promise<Entry[]> {
        const suggest = app.workspace.editorSuggest.suggests[0] as FileSuggest<AutocompleteItem>;
        // The list of link targets is kept until the popover closes, and none is open here.
        suggest.suggestManager.fileSuggestions = null;
        const items = await suggest.getSuggestions({ query } as EditorSuggestContext);
        return items.filter((item) => item.type === 'alias').map((item) => ({ alias: item.alias ?? '', path: `${item.path}.md` }));
      }

      /**
       * Asks a real Quick switcher modal for its title and alias matches.
       *
       * @param query - What the user typed.
       * @returns The alias-shaped matches, in the listed order.
       */
      function readSwitcher(query: string): Entry[] {
        const switcher = app.internalPlugins.getPluginById('switcher')?.instance;
        if (!switcher) {
          throw new Error('The core Quick switcher has no instance.');
        }
        const entries: Entry[] = [];
        for (const suggestion of new switcher.QuickSwitcherModal(app, switcher.options).getSuggestions(query)) {
          if (suggestion.type === 'alias') {
            entries.push({ alias: suggestion.alias, path: suggestion.file.path });
          }
        }
        return entries;
      }

      /**
       * Makes the plugin build every note's names again, so nothing remembered about the old lists of names is left.
       */
      function forgetNames(): void {
        for (const note of notes) {
          const file = app.vault.getFileByPath(note.path);
          if (!file) {
            throw new Error(`Note is missing from the vault: ${note.path}`);
          }
          app.metadataCache.trigger('changed', file, note.content, app.metadataCache.getFileCache(file));
        }
      }

      /**
       * Types whole queries into the Quick switcher letter by letter, deletes them again, and compares every step with
       * the same query asked about names nothing was asked about before.
       *
       * @param queries - The whole queries.
       * @returns The steps that listed something else.
       */
      function findTypedQueriesWithOtherAnswer(queries: readonly string[]): string[] {
        const steps = queries.flatMap((query) => {
          const prefixes = Array.from(query, (_letter, index) => query.slice(0, index + 1));
          return [...prefixes, ...[...prefixes].reverse()];
        });
        forgetNames();
        const typedAnswers = steps.map((step) => JSON.stringify(readSwitcher(step)));

        return steps.filter((step, index) => {
          forgetNames();
          return JSON.stringify(readSwitcher(step)) !== typedAnswers[index];
        });
      }

      try {
        for (const note of notes) {
          if (!app.vault.getFileByPath(note.path)) {
            await app.vault.create(note.path, note.content);
          }
        }

        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the name index to read the people`s properties',
          predicate: () => notes.every((note) => app.metadataCache.getCache(note.path)?.frontmatter !== undefined) && api.getPathsByName('Quasha Zulubravo')?.length === 1,
          timeoutInMilliseconds: frontmatterWaitMs
        });

        return {
          autocompleteByEmptyQuery: await readAutocomplete(''),
          autocompleteByLastName: await readAutocomplete('Zulubravo'),
          autocompleteByShortForm: await readAutocomplete('Quasha'),
          error: null,
          pathsByGuess: api.getPathsByName('Quasha Zulubravo') ?? [],
          switcherByLastAndMiddleName: readSwitcher('Quicksilver Wintergreen'),
          switcherByLastName: readSwitcher('Zulubravo'),
          switcherByShortForm: readSwitcher('Quasha'),
          titles: api.getTitles(alexanderPath),
          typedQueriesWithOtherAnswer: findTypedQueriesWithOtherAnswer(['Quasha Zulubravo', 'zulu-quasha', 'Quó wintergreen', 'ΑΝΑΣΤΑΣΙΑ'])
        };
      } catch (error) {
        return { ...empty, error: String(error) };
      }
    },
    input: {
      ALEXANDER_PATH,
      FRONTMATTER_WAIT_IN_MS,
      NOTES: [...NOTES, MIDDLE_NAMED_NOTE, GREEK_NAMED_NOTE],
      POLL_IN_MS
    },
    vaultPath: getTemporaryVault().path
  });
}

function sortByPath(entries: readonly Entry[]): Entry[] {
  return [...entries].sort((a, b) => a.path.localeCompare(b.path));
}
