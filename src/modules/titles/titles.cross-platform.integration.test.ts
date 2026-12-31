/**
 * @file
 *
 * Integration suite for the `Titles` module, against a real Obsidian:
 *
 * - The published API answers the per-note read and names the configured properties.
 * - A title joins the name index's reverse lookup, and a second configured property does too.
 * - A title is NOT offered by `getLinkSuggestions()` by default, which stays entry-for-entry
 *   Obsidian's — and IS offered, appended after everything Obsidian would have built, once
 *   `shouldOfferTitlesInLinkSuggestions` is switched on.
 * - A name pattern builds names from language-keyed name parts as Obsidian itself parses the YAML,
 *   one language at a time, and those names join the name index.
 * - A name pattern holding `file.basename` names a note after its file, and a rename changes the built names in the API,
 *   the name index and the Quick switcher.
 * - A note whose frontmatter does not parse (a key written twice) has no titles, as Obsidian reads it,
 *   and the module says so in the console rather than leaving it silent.
 * - The core Quick switcher finds a note by a title that is not an alias, opens it when chosen, keeps one entry per
 *   title across a core-plugin disable and enable, and finds a built name too.
 * - Switching the module off takes every one of those answers with it, whatever that setting says.
 *
 * Named `*.cross-platform.integration.test.ts` so the desktop AND android projects both collect it:
 * none of this is platform-specific, and the API is the one a consumer calls on either.
 */

import type {
  LinkSuggestion,
  QuickSwitcherModal
} from '@obsidian-typings/obsidian-public-latest';

import dedent from 'dedent';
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

/**
 * The published API, as a consumer compiles against it — the shape the root `api.d.ts` declares.
 *
 * Declared here rather than imported, because an `evalInObsidian` closure is type-checked in this
 * module's scope but cannot carry a value across.
 */
interface AdvancedMetadataCacheApi {
  readonly getLinkSuggestionsOriginal: () => LinkSuggestion[];
  readonly getLinkSuggestionsSafe: () => Promise<LinkSuggestion[] | null>;
  readonly getPathsByName: (name: string) => null | string[];
  readonly getTitlePropertyNames: () => string[];
  readonly getTitles: (pathOrFile: string) => string[];
}

/**
 * What the broken-frontmatter scenario saw.
 */
interface BrokenFrontmatterResult {
  readonly error: null | string;
  readonly firstSectionType: null | string;
  readonly hasFrontmatter: boolean;
  readonly titles: string[];
  readonly warnings: string[];
}

/**
 * What the file-name pattern scenario answered, before and after the note was renamed.
 */
interface FileNamePatternResult {
  readonly error: null | string;
  readonly pathsByNewNameAfter: string[];
  readonly pathsByOldNameAfter: string[];
  readonly pathsByOldNameBefore: string[];
  readonly switcherAfter: SwitcherEntry[];
  readonly titlesAfter: string[];
  readonly titlesBefore: string[];
}

interface ObsidianLibStateBag {
  readonly pluginApiRegistry?: PluginApiRegistryWrapper;
}

/**
 * The note the person scenario creates, and the names it asks about.
 */
interface PersonQuery {
  /**
   * A name the note must NOT answer to.
   */
  readonly absentName: string;
  readonly content: string;

  /**
   * A name the note must answer to, asked in another case than it was written.
   */
  readonly name: string;
  readonly path: string;

  /**
   * The name whose presence in the index says the note was indexed.
   */
  readonly readyName: string;
  readonly switcherName: string;
}

/**
 * What the person scenario answered.
 */
interface PersonResult {
  readonly error: null | string;
  readonly pathsByBuiltName: string[];
  readonly pathsByMixedName: string[];
  readonly switcherByBuiltName: SwitcherEntry[];
  readonly titles: string[];
}

/**
 * The registry record, as the published wire protocol carries it.
 *
 * The suite reads the registry directly rather than through `watchPluginApi`, for two reasons: the
 * serialized renderer closure cannot import a value, and this IS the documented route for a consumer
 * that does not use `@mnaoumov/obsidian-lib` — so the check covers the protocol as well as the answers.
 */
interface PluginApiRecord {
  readonly api: AdvancedMetadataCacheApi;
  readonly apiVersion: string;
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

/**
 * A title or alias match the core Quick switcher offered.
 */
interface SwitcherEntry {
  readonly alias: string;
  readonly path: string;
}

/**
 * A real Quick switcher modal and the title and alias matches it offered.
 */
interface SwitcherQuery {
  readonly entries: SwitcherEntry[];
  readonly modal: QuickSwitcherModal;
}

/**
 * What one run of the scenario answered.
 */
interface TitlesResult {
  readonly error: null | string;
  readonly fastCount: number;
  readonly isTitleOfferedAsSuggestion: boolean;
  readonly openedPathAfterChoosingTitle: null | string;
  readonly originalCount: number;
  readonly pathsByHeading: string[];
  readonly pathsByOwnName: string[];
  readonly pathsByTitle: string[];
  readonly propertyNames: string[];

  /**
   * The Quick switcher's title matches for the second title, after the core plugin was disabled and enabled again.
   */
  readonly switcherAfterCoreToggle: SwitcherEntry[];

  /**
   * The Quick switcher's title matches for the second title.
   */
  readonly switcherByHeading: SwitcherEntry[];
  readonly titles: string[];

  /**
   * Where the title entry sits in the answered array, or `-1` when it is not there.
   *
   * Compared against {@link TitlesResult.originalCount} rather than against a whole expected array:
   * `LinkSuggestion` carries a live `TFile`, which cannot cross the transport, and the one property
   * worth asserting is positional anyway — a title entry must sit PAST everything Obsidian's own walk
   * produced, so that array stays a strict prefix of this one.
   */
  readonly titleSuggestionIndex: number;
}

const NOTE_BASENAME = 'titles-target';
const NOTE_PATH = `${NOTE_BASENAME}.md`;
const NOTE_TITLE = 'Titles Integration Real Name';
const NOTE_HEADING = 'Titles Integration Second Name';
const NOTE_CONTENT = `---\ntitle: ${NOTE_TITLE}\nheading: ${NOTE_HEADING}\n---\n# Target\n`;
const BROKEN_PATH = 'titles-broken-frontmatter.md';
const BROKEN_CONTENT = '---\ntitle: Titles Broken Real Name\nmtime: 2026-07-21\nmtime: 2026-11-03\n---\n# Broken\n';
const PERSON_PATH = 'titles-person.md';
const PERSON_CONTENT = dedent`
  ---
  lastName:
    Коваленко: [uk, ru]
    Kovalenko: [en]
  firstName:
    Олена: [uk]
    Елена: [ru]
    Olena: [en]
    Helen: [en]
  ---\n
`;
const PERSON_QUERY: PersonQuery = {
  absentName: 'Helen Коваленко',
  content: PERSON_CONTENT,
  name: 'олена коваленко',
  path: PERSON_PATH,
  readyName: 'Helen Kovalenko',
  switcherName: 'Helen Kovalenko'
};
const ALIAS_PROPERTIES_PATH = 'titles-alias-properties.md';
const ALIAS_PROPERTIES_QUERY: PersonQuery = {
  absentName: 'documentId',
  content: dedent`
    ---
    documentId: 98765432
    obj:
      key: Titles Computed Alias Alpha
    aliasProperties:
      - documentId
      - obj.key
    ---\n
  `,
  name: 'titles computed alias alpha',
  path: ALIAS_PROPERTIES_PATH,
  readyName: '98765432',
  switcherName: 'Titles Computed Alias Alpha'
};

const DISTRO_CONTENT = dedent`
  ---
  distro: [Ubuntu, Debian]
  ---\n
`;
const DISTRO_OLD_PATH = 'titles-firewall.md';
const DISTRO_NEW_PATH = 'titles-network-filter.md';

/*
 * Every wait is for work already in flight - the plugin loaded before this suite ran, and the note
 * is created a few lines above - so they are generous, not budgets. Their SUM (29 s) has to stay
 * under the transport's per-command cap, since this closure holds one `Runtime.evaluate` open for
 * the whole scenario.
 */
const API_WAIT_IN_MS = 5000;
const FRONTMATTER_WAIT_IN_MS = 10_000;
const INDEX_WAIT_IN_MS = 10_000;
const OPEN_WAIT_IN_MS = 4000;
const POLL_IN_MS = 100;
const SCENARIO_TIMEOUT_IN_MS = 120_000;

describe('Titles module', () => {
  beforeAll(async () => {
    const result = await applyPluginSettings({
      isNamesModuleEnabled: true,
      isTitlesModuleEnabled: true,
      // Stated rather than left to the default: the vault is shared, and the first case below is the
      // one that proves the default. Inheriting a `true` from an earlier run would falsify it.
      shouldOfferTitlesInLinkSuggestions: false,
      titlePropertyNames: ['title', 'heading']
    });
    expect(result.error).toBeNull();
  }, SCENARIO_TIMEOUT_IN_MS);

  afterAll(async () => {
    // The vault is shared with every other suite in this project, and both modules are off by
    // default.
    await applyPluginSettings({
      isNamesModuleEnabled: false,
      isTitlesModuleEnabled: false,
      shouldOfferTitlesInLinkSuggestions: false,
      titleNamePatterns: [],
      titlePropertyNames: ['title']
    });
  }, SCENARIO_TIMEOUT_IN_MS);

  it('answers by title through the API and through the name index, and offers none of it to the autocomplete', async () => {
    const result = await runScenario();

    expect(result.error).toBeNull();
    expect(result.propertyNames).toEqual(['title', 'heading']);
    expect(result.titles).toEqual([NOTE_TITLE, NOTE_HEADING]);

    expect(result.pathsByTitle).toEqual([NOTE_PATH]);
    expect(result.pathsByHeading).toEqual([NOTE_PATH]);
    expect(result.pathsByOwnName).toEqual([NOTE_PATH]);

    // What the module does NOT do until it is asked to: the `[[` list stays Obsidian's own, entry
    // for entry, which is the parity claim the README and the demo vault both make.
    expect(result.isTitleOfferedAsSuggestion).toBe(false);
    expect(result.fastCount).toBe(result.originalCount);

    /*
     * The Quick switcher reads aliases itself and never asks the name index, so the title reaches it only through the
     * module's own patch. Not gated by the autocomplete setting, which is still off here.
     */
    expect(result.switcherByHeading).toEqual([{ alias: NOTE_HEADING, path: NOTE_PATH }]);
    expect(result.openedPathAfterChoosingTitle).toBe(NOTE_PATH);
    expect(result.switcherAfterCoreToggle).toEqual([{ alias: NOTE_HEADING, path: NOTE_PATH }]);
  }, SCENARIO_TIMEOUT_IN_MS);

  it('offers the title to the autocomplete once asked to, appended after everything Obsidian would offer', async () => {
    const switchOn = await applyPluginSettings({ shouldOfferTitlesInLinkSuggestions: true });
    expect(switchOn.error).toBeNull();

    const result = await runScenario();

    expect(result.error).toBeNull();
    expect(result.isTitleOfferedAsSuggestion).toBe(true);

    /*
     * The array grew, and the title landed PAST the end of Obsidian's own — so Obsidian's array is
     * still a strict prefix of this one and the difference is exactly a suffix. That is what makes
     * the parity claim survive as "with this off" rather than being quietly abandoned.
     */
    expect(result.fastCount).toBeGreaterThan(result.originalCount);
    expect(result.titleSuggestionIndex).toBeGreaterThanOrEqual(result.originalCount);

    // The reverse lookup is unchanged by the setting: it never needed it.
    expect(result.pathsByTitle).toEqual([NOTE_PATH]);
  }, SCENARIO_TIMEOUT_IN_MS);

  it('builds names from language-keyed name parts as Obsidian parses them, one language at a time', async () => {
    const patterns = await applyPluginSettings({ titleNamePatterns: [['firstName', 'lastName']] });
    expect(patterns.error).toBeNull();

    const result = await runPersonScenario();

    expect(result.error).toBeNull();
    expect(result.titles).toEqual(['Олена Коваленко', 'Елена Коваленко', 'Olena Kovalenko', 'Helen Kovalenko']);
    expect(result.pathsByBuiltName).toEqual([PERSON_PATH]);
    expect(result.pathsByMixedName).toEqual([]);
    expect(result.switcherByBuiltName).toEqual([{ alias: 'Helen Kovalenko', path: PERSON_PATH }]);
  }, SCENARIO_TIMEOUT_IN_MS);

  it('names a note by the values of the properties it lists under aliasProperties, nested ones included', async () => {
    const result = await runPersonScenario(ALIAS_PROPERTIES_QUERY);

    expect(result.error).toBeNull();
    // Obsidian parses the unquoted id as a number; it names the note as the text that was typed.
    expect(result.titles).toEqual(['98765432', 'Titles Computed Alias Alpha']);
    expect(result.pathsByBuiltName).toEqual([ALIAS_PROPERTIES_PATH]);
    expect(result.pathsByMixedName).toEqual([]);
    expect(result.switcherByBuiltName).toEqual([{ alias: 'Titles Computed Alias Alpha', path: ALIAS_PROPERTIES_PATH }]);
  }, SCENARIO_TIMEOUT_IN_MS);

  it('builds names from a property and the file name, and follows a rename', async () => {
    const patterns = await applyPluginSettings({ titleNamePatterns: [['distro', 'file.basename']] });
    expect(patterns.error).toBeNull();

    const result = await runFileNamePatternScenario();

    expect(result.error).toBeNull();
    expect(result.titlesBefore).toEqual(['Ubuntu titles-firewall', 'Debian titles-firewall']);
    expect(result.pathsByOldNameBefore).toEqual([DISTRO_OLD_PATH]);

    expect(result.titlesAfter).toEqual(['Ubuntu titles-network-filter', 'Debian titles-network-filter']);
    expect(result.pathsByOldNameAfter).toEqual([]);
    expect(result.pathsByNewNameAfter).toEqual([DISTRO_NEW_PATH]);
    expect(result.switcherAfter).toEqual([{ alias: 'Debian titles-network-filter', path: DISTRO_NEW_PATH }]);
  }, SCENARIO_TIMEOUT_IN_MS);

  it('reports a note whose frontmatter does not parse, which Obsidian leaves without titles', async () => {
    const result = await runBrokenFrontmatterScenario();

    expect(result.error).toBeNull();
    // Pins Obsidian's own behavior: the block stays a `yaml` section and nothing is read out of it.
    expect(result.firstSectionType).toBe('yaml');
    expect(result.hasFrontmatter).toBe(false);
    expect(result.titles).toEqual([]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain(BROKEN_PATH);
  }, SCENARIO_TIMEOUT_IN_MS);

  it('takes every answer away when the module is switched off, whatever the autocomplete setting says', async () => {
    // Left ON deliberately by the case above, so this proves the `Titles` toggle is what gates the
    // whole thing rather than the two settings being independent switches over the same array.
    const switchOff = await applyPluginSettings({ isTitlesModuleEnabled: false });
    expect(switchOff.error).toBeNull();

    const result = await runScenario();

    expect(result.error).toBeNull();
    expect(result.propertyNames).toEqual([]);
    expect(result.titles).toEqual([]);
    expect(result.pathsByTitle).toEqual([]);
    expect(result.isTitleOfferedAsSuggestion).toBe(false);
    expect(result.fastCount).toBe(result.originalCount);
    expect(result.switcherByHeading).toEqual([]);

    // The note's own name is not the module's to take away.
    expect(result.pathsByOwnName).toEqual([NOTE_PATH]);
  }, SCENARIO_TIMEOUT_IN_MS);
});

/**
 * Creates a note whose frontmatter writes a key twice, and watches the console for the module's report.
 *
 * @returns What Obsidian parsed and what the plugin reported.
 */
async function runBrokenFrontmatterScenario(): Promise<BrokenFrontmatterResult> {
  return evalInObsidian({
    async callback({
      app,
      BROKEN_CONTENT: brokenContent,
      BROKEN_PATH: brokenPath,
      INDEX_WAIT_IN_MS: indexWaitMs,
      lib: { waitUntil },
      POLL_IN_MS: pollMs
    }) {
      const empty: BrokenFrontmatterResult = { error: null, firstSectionType: null, hasFrontmatter: false, titles: [], warnings: [] };
      const records = (window as PluginApiRegistryHolder).__obsidianLib?.pluginApiRegistry?.value?.records;
      const api = (records?.['advanced-metadata-cache'] ?? []).find((record) => !record.isRevoked)?.api;

      if (!api) {
        return { ...empty, error: 'No live API record' };
      }

      const warnings: string[] = [];
      const originalWarn = console.warn;
      console.warn = (...parameters: unknown[]): void => {
        if (String(parameters[0]).includes(brokenPath)) {
          warnings.push(String(parameters[0]));
        }
        originalWarn.apply(console, parameters);
      };

      try {
        const existing = app.vault.getAbstractFileByPath(brokenPath);

        if (existing) {
          await app.fileManager.trashFile(existing);
        }

        await app.vault.create(brokenPath, brokenContent);

        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the module to report the note',
          predicate: () => warnings.length > 0,
          timeoutInMilliseconds: indexWaitMs
        });

        const cache = app.metadataCache.getCache(brokenPath);

        return {
          error: null,
          firstSectionType: cache?.sections?.[0]?.type ?? null,
          hasFrontmatter: cache?.frontmatter !== undefined,
          titles: api.getTitles(brokenPath),
          warnings
        };
      } catch (error) {
        return { ...empty, error: String(error), warnings };
      } finally {
        // eslint-disable-next-line require-atomic-updates -- Restores what this closure replaced; nothing else swaps it.
        console.warn = originalWarn;
      }
    },
    input: {
      BROKEN_CONTENT,
      BROKEN_PATH,
      INDEX_WAIT_IN_MS,
      POLL_IN_MS
    },
    vaultPath: getTemporaryVault().path
  });
}

/**
 * Creates a note named after its file and a property, asks what it is called, renames it and asks again.
 *
 * @returns What the plugin answered on both sides of the rename.
 */
async function runFileNamePatternScenario(): Promise<FileNamePatternResult> {
  return evalInObsidian({
    async callback({
      app,
      DISTRO_CONTENT: distroContent,
      DISTRO_NEW_PATH: newPath,
      DISTRO_OLD_PATH: oldPath,
      INDEX_WAIT_IN_MS: indexWaitMs,
      lib: { waitUntil },
      POLL_IN_MS: pollMs
    }) {
      const empty: FileNamePatternResult = {
        error: null,
        pathsByNewNameAfter: [],
        pathsByOldNameAfter: [],
        pathsByOldNameBefore: [],
        switcherAfter: [],
        titlesAfter: [],
        titlesBefore: []
      };
      const records = (window as PluginApiRegistryHolder).__obsidianLib?.pluginApiRegistry?.value?.records;
      const api = (records?.['advanced-metadata-cache'] ?? []).find((record) => !record.isRevoked)?.api;

      if (!api) {
        return { ...empty, error: 'No live API record' };
      }

      try {
        for (const path of [oldPath, newPath]) {
          const existing = app.vault.getAbstractFileByPath(path);

          if (existing) {
            await app.fileManager.trashFile(existing);
          }
        }

        const file = await app.vault.create(oldPath, distroContent);

        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the name index to pick up the built names',
          predicate: () => (api.getPathsByName('Ubuntu titles-firewall') ?? []).includes(oldPath),
          timeoutInMilliseconds: indexWaitMs
        });

        const pathsByOldNameBefore = api.getPathsByName('Ubuntu titles-firewall') ?? [];
        const titlesBefore = api.getTitles(oldPath);

        await app.vault.rename(file, newPath);

        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the name index to follow the rename',
          predicate: () => (api.getPathsByName('Ubuntu titles-network-filter') ?? []).includes(newPath),
          timeoutInMilliseconds: indexWaitMs
        });

        const switcher = app.internalPlugins.getPluginById('switcher')?.instance;

        if (!switcher) {
          return { ...empty, error: 'The core Quick switcher plugin is missing.' };
        }

        const switcherAfter: SwitcherEntry[] = [];

        for (const suggestion of new switcher.QuickSwitcherModal(app, switcher.options).getSuggestions('Debian titles-network-filter')) {
          if (suggestion.type === 'alias') {
            switcherAfter.push({ alias: suggestion.alias, path: suggestion.file.path });
          }
        }

        return {
          error: null,
          pathsByNewNameAfter: api.getPathsByName('Debian titles-network-filter') ?? [],
          pathsByOldNameAfter: api.getPathsByName('Ubuntu titles-firewall') ?? [],
          pathsByOldNameBefore,
          switcherAfter,
          titlesAfter: api.getTitles(newPath),
          titlesBefore
        };
      } catch (error) {
        return { ...empty, error: String(error) };
      }
    },
    input: {
      DISTRO_CONTENT,
      DISTRO_NEW_PATH,
      DISTRO_OLD_PATH,
      INDEX_WAIT_IN_MS,
      POLL_IN_MS
    },
    vaultPath: getTemporaryVault().path
  });
}

/**
 * Creates a person note whose name parts are keyed by language, and asks what it is called.
 *
 * @returns What the plugin answered.
 */
async function runPersonScenario(personQuery: PersonQuery = PERSON_QUERY): Promise<PersonResult> {
  return evalInObsidian({
    async callback({
      app,
      FRONTMATTER_WAIT_IN_MS: frontmatterWaitMs,
      INDEX_WAIT_IN_MS: indexWaitMs,
      lib: { waitUntil },
      POLL_IN_MS: pollMs,
      QUERY: { absentName, content: personContent, name, path: personPath, readyName, switcherName }
    }) {
      const empty: PersonResult = { error: null, pathsByBuiltName: [], pathsByMixedName: [], switcherByBuiltName: [], titles: [] };
      const records = (window as PluginApiRegistryHolder).__obsidianLib?.pluginApiRegistry?.value?.records;
      const api = (records?.['advanced-metadata-cache'] ?? []).find((record) => !record.isRevoked)?.api;

      if (!api) {
        return { ...empty, error: 'No live API record' };
      }

      /**
       * Asks a real Quick switcher modal for its title and alias matches.
       *
       * @param query - What the user typed.
       * @returns The alias-shaped matches.
       */
      function readSwitcherEntries(query: string): SwitcherEntry[] {
        const switcher = app.internalPlugins.getPluginById('switcher')?.instance;
        if (!switcher) {
          return [];
        }
        const entries: SwitcherEntry[] = [];
        for (const suggestion of new switcher.QuickSwitcherModal(app, switcher.options).getSuggestions(query)) {
          if (suggestion.type === 'alias') {
            entries.push({ alias: suggestion.alias, path: suggestion.file.path });
          }
        }
        return entries;
      }

      try {
        const existing = app.vault.getAbstractFileByPath(personPath);

        if (existing) {
          await app.fileManager.trashFile(existing);
        }

        await app.vault.create(personPath, personContent);

        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'Obsidian to parse the person note`s frontmatter',
          predicate: () => app.metadataCache.getCache(personPath)?.frontmatter !== undefined,
          timeoutInMilliseconds: frontmatterWaitMs
        });

        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the name index to pick up the built names',
          predicate: () => (api.getPathsByName(readyName) ?? []).includes(personPath),
          timeoutInMilliseconds: indexWaitMs
        });

        return {
          error: null,
          pathsByBuiltName: api.getPathsByName(name) ?? [],
          pathsByMixedName: api.getPathsByName(absentName) ?? [],
          switcherByBuiltName: readSwitcherEntries(switcherName),
          titles: api.getTitles(personPath)
        };
      } catch (error) {
        return { ...empty, error: String(error) };
      }
    },
    input: {
      FRONTMATTER_WAIT_IN_MS,
      INDEX_WAIT_IN_MS,
      POLL_IN_MS,
      QUERY: personQuery
    },
    vaultPath: getTemporaryVault().path
  });
}

/**
 * Creates the fixture note and asks every documented question about it.
 *
 * @returns What the plugin answered.
 */
async function runScenario(): Promise<TitlesResult> {
  return evalInObsidian({
    async callback({
      API_WAIT_IN_MS: apiWaitMs,
      app,
      FRONTMATTER_WAIT_IN_MS: frontmatterWaitMs,
      INDEX_WAIT_IN_MS: indexWaitMs,
      lib: { waitUntil },
      NOTE_BASENAME: noteBasename,
      NOTE_CONTENT: noteContent,
      NOTE_HEADING: noteHeading,
      NOTE_PATH: notePath,
      NOTE_TITLE: noteTitle,
      OPEN_WAIT_IN_MS: openWaitMs,
      POLL_IN_MS: pollMs
    }) {
      const empty: TitlesResult = {
        error: null,
        fastCount: 0,
        isTitleOfferedAsSuggestion: false,
        openedPathAfterChoosingTitle: null,
        originalCount: 0,
        pathsByHeading: [],
        pathsByOwnName: [],
        pathsByTitle: [],
        propertyNames: [],
        switcherAfterCoreToggle: [],
        switcherByHeading: [],
        titles: [],
        titleSuggestionIndex: -1
      };

      const existing = app.vault.getAbstractFileByPath(notePath);

      if (existing) {
        await app.fileManager.trashFile(existing);
      }

      await app.vault.create(notePath, noteContent);

      /**
       * Reads this plugin's live API record straight out of the published registry.
       *
       * @returns The record, or nothing while none is published.
       */
      function readLiveRecord(): null | PluginApiRecord {
        const records = (window as PluginApiRegistryHolder).__obsidianLib?.pluginApiRegistry?.value?.records;
        return (records?.['advanced-metadata-cache'] ?? []).find((record) => !record.isRevoked) ?? null;
      }

      try {
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the plugin to publish its API to the registry',
          predicate: () => readLiveRecord() !== null,
          timeoutInMilliseconds: apiWaitMs
        });

        const record = readLiveRecord();

        if (!record) {
          return { ...empty, error: 'No live API record' };
        }

        if (!record.apiVersion.startsWith('1.')) {
          return { ...empty, error: `Unexpected API contract version ${record.apiVersion}` };
        }

        const api = record.api;

        /**
         * Asks the name index which notes answer to a name, reading a switched-off module as none.
         *
         * @param name - A basename, alias or title.
         * @returns The paths of the notes carrying it.
         */
        function getPathsByName(name: string): string[] {
          return api.getPathsByName(name) ?? [];
        }

        await api.getLinkSuggestionsSafe();

        // The note is created after the eager build, so its entry arrives with the `changed` event.
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'the name index to pick up the newly created note',
          predicate: () => getPathsByName(noteBasename).includes(notePath),
          timeoutInMilliseconds: indexWaitMs
        });

        /*
         * And a SECOND wait, for the frontmatter specifically. `vault.create` resolves before the
         * metadata cache has parsed the note, and the wait above cannot stand in for this one: a
         * note's basename is known from the `create` event alone, so it lands in the name index
         * while its `title` is still unparsed — which is a read of an empty frontmatter dressed up
         * as a failing assertion.
         */
        await waitUntil({
          intervalInMilliseconds: pollMs,
          message: 'Obsidian to parse the new note`s frontmatter',
          predicate: () => app.metadataCache.getCache(notePath)?.frontmatter?.['title'] === noteTitle,
          timeoutInMilliseconds: frontmatterWaitMs
        });

        const fast = app.metadataCache.getLinkSuggestions();
        const titleSuggestionIndex = fast.findIndex((suggestion) => suggestion.alias === noteTitle);

        const switcherPlugin = app.internalPlugins.getPluginById('switcher');
        if (!switcherPlugin) {
          return { ...empty, error: 'The core Quick switcher plugin is missing.' };
        }

        /**
         * Asks a real Quick switcher modal, as the core command builds it, for its title and alias matches of the note's
         * heading typed as the query.
         *
         * @returns The modal itself and its alias-shaped matches.
         */
        function querySwitcherByHeading(): SwitcherQuery {
          const switcher = switcherPlugin?.instance;
          if (!switcher) {
            throw new Error('The core Quick switcher has no instance.');
          }
          const modal = new switcher.QuickSwitcherModal(app, switcher.options);
          const entries: SwitcherEntry[] = [];
          for (const suggestion of modal.getSuggestions(noteHeading)) {
            if (suggestion.type === 'alias') {
              entries.push({ alias: suggestion.alias, path: suggestion.file.path });
            }
          }
          return { entries, modal };
        }

        const byHeading = querySwitcherByHeading();
        let openedPathAfterChoosingTitle: null | string = null;
        const chosen = byHeading.modal.getSuggestions(noteHeading).find((suggestion) => suggestion.type === 'alias');
        if (chosen) {
          byHeading.modal.onChooseSuggestion(chosen, new KeyboardEvent('keydown'));
          await waitUntil({
            intervalInMilliseconds: pollMs,
            message: 'the chosen title to open its note',
            predicate: () => app.workspace.getActiveFile()?.path === notePath,
            timeoutInMilliseconds: openWaitMs
          });
          openedPathAfterChoosingTitle = app.workspace.getActiveFile()?.path ?? null;
        }

        // `true` is the `isEnabledByUser` argument the Core plugins settings toggle passes.
        switcherPlugin.disable(true);
        await switcherPlugin.enable(true);

        return {
          ...empty,
          fastCount: fast.length,
          isTitleOfferedAsSuggestion: titleSuggestionIndex !== -1,
          openedPathAfterChoosingTitle,
          originalCount: api.getLinkSuggestionsOriginal().length,
          pathsByHeading: getPathsByName(noteHeading),
          pathsByOwnName: getPathsByName(noteBasename),
          pathsByTitle: getPathsByName(noteTitle),
          propertyNames: api.getTitlePropertyNames(),
          switcherAfterCoreToggle: querySwitcherByHeading().entries,
          switcherByHeading: byHeading.entries,
          titles: api.getTitles(notePath),
          titleSuggestionIndex
        };
      } catch (error) {
        return { ...empty, error: String(error) };
      }
    },
    input: {
      API_WAIT_IN_MS,
      FRONTMATTER_WAIT_IN_MS,
      INDEX_WAIT_IN_MS,
      NOTE_BASENAME,
      NOTE_CONTENT,
      NOTE_HEADING,
      NOTE_PATH,
      NOTE_TITLE,
      OPEN_WAIT_IN_MS,
      POLL_IN_MS
    },
    vaultPath: getTemporaryVault().path
  });
}
