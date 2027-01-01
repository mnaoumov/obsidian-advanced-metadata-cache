import type {
  App as AppOriginal,
  TFile as TFileOriginal
} from 'obsidian';
import type { TFile } from 'obsidian-test-mocks/obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import dedent from 'dedent';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';

import { PluginSettings } from '../../plugin-settings.ts';
import {
  parseCommaSeparatedLines,
  TitleIndex
} from './title-index.ts';

describe('TitleIndex', () => {
  let app: App;
  let settings: PluginSettings;
  let titleIndex: TitleIndex;

  beforeEach(() => {
    app = App.createConfigured__();
    settings = new PluginSettings();
    settings.isTitlesModuleEnabled = true;

    titleIndex = new TitleIndex({
      app: castTo<AppOriginal>(app),
      pluginSettingsComponent: strictProxy<PluginSettingsComponent>({ settings })
    });
  });

  describe('onChange', () => {
    it('should tell every listener until it unsubscribes, even after another one threw', () => {
      const consoleError = vi.spyOn(console, 'error').mockReturnValue(undefined);
      const error = new Error('A consumer failed');
      titleIndex.onChange(() => {
        throw error;
      });
      const listener = vi.fn();
      const unsubscribe = titleIndex.onChange(listener);

      titleIndex.notify();
      unsubscribe();
      titleIndex.notify();

      expect(listener.mock.calls).toEqual([[null]]);
      expect(consoleError).toHaveBeenCalledWith(error);
      consoleError.mockRestore();
    });
  });

  describe('getTitlePropertyNames', () => {
    it('should answer with the configured properties', () => {
      settings.titlePropertyNames = ['title', 'heading'];

      expect(titleIndex.getTitlePropertyNames()).toEqual(['title', 'heading']);
    });

    it('should answer with nothing while the module is off', () => {
      settings.isTitlesModuleEnabled = false;

      expect(titleIndex.getTitlePropertyNames()).toEqual([]);
    });

    it('should drop the blanks and the repeats a free-text list collects', () => {
      settings.titlePropertyNames = ['title', '  ', ' heading ', 'title', ''];

      expect(titleIndex.getTitlePropertyNames()).toEqual(['title', 'heading']);
    });
  });

  describe('getTitleSources', () => {
    beforeEach(() => {
      settings.titleNamePatterns = [['lastName', 'firstName'], ['firstName']];
      settings.titlePropertyNames = ['title', 'heading'];
    });

    it('should clean the settings once while they read the same', () => {
      const sources = titleIndex.getTitleSources();

      expect(titleIndex.getTitleSources()).toBe(sources);

      // A saved setting is a new list even when nothing in it changed.
      settings.titleNamePatterns = [['lastName', 'firstName'], ['firstName']];
      settings.titlePropertyNames = ['title', 'heading'];
      expect(titleIndex.getTitleSources()).toBe(sources);
    });

    it.each([
      {
        change: (): void => {
          settings.titlePropertyNames[1] = 'caption';
        },
        expectedSources: { propertyNames: ['title', 'caption'] },
        name: 'a property name replaced in place'
      },
      {
        change: (): void => {
          settings.titlePropertyNames.push('caption');
        },
        expectedSources: { propertyNames: ['title', 'heading', 'caption'] },
        name: 'a property name added in place'
      },
      {
        change: (): void => {
          settings.titleNamePatterns[1]?.push('nickname');
        },
        expectedSources: { namePatterns: [['lastName', 'firstName'], ['firstName', 'nickname']] },
        name: 'a pattern part added in place'
      },
      {
        change: (): void => {
          settings.titleNamePatterns[1] = ['nickname'];
        },
        expectedSources: { namePatterns: [['lastName', 'firstName'], ['nickname']] },
        name: 'a pattern replaced in place'
      },
      {
        change: (): void => {
          settings.titleNamePatterns.push(['nickname']);
        },
        expectedSources: { namePatterns: [['lastName', 'firstName'], ['firstName'], ['nickname']] },
        name: 'a pattern added in place'
      },
      {
        change: (): void => {
          settings.titleNamePatterns.pop();
        },
        expectedSources: { namePatterns: [['lastName', 'firstName']] },
        name: 'a pattern removed in place'
      },
      {
        change: (): void => {
          settings.aliasPropertiesPropertyName = 'names';
        },
        expectedSources: { aliasPropertiesPropertyName: 'names' },
        name: 'the key of the listed properties'
      },
      {
        change: (): void => {
          settings.isTitlesModuleEnabled = false;
        },
        expectedSources: { aliasPropertiesPropertyName: '', namePatterns: [], propertyNames: [] },
        name: 'the module switched off'
      }
    ])('should follow $name', ({ change, expectedSources }) => {
      titleIndex.getTitleSources();

      change();

      expect(titleIndex.getTitleSources()).toMatchObject(expectedSources);
    });
  });

  describe('getCommonAliasNames', () => {
    beforeEach(() => {
      settings.titleNamePatterns = [['lastName', 'firstName'], ['firstName', 'lastName']];
      settings.commonAliases = [['Олександр', 'Александр', 'Саша'], ['Олександра', 'Саша']];
    });

    it('should build every pattern with the other forms of a name part', () => {
      const file = createNote('Alpha.md', '---\nlastName: Майзліш\nfirstName: олександр\n---\n');

      expect(readCommonAliasNames(file)).toEqual(['Майзліш Александр', 'Майзліш Саша', 'Александр Майзліш', 'Саша Майзліш']);
      // A guess is no title: a plugin that asks what the note is called must not get it.
      expect(readTitles(file)).toEqual(['Майзліш олександр', 'олександр Майзліш']);
    });

    it('should find by a short form that belongs to several names, and never cross from one name to the other', () => {
      const file = createNote('Alpha.md', '---\nlastName: Коваль\nfirstName: Олександра\n---\n');

      expect(readCommonAliasNames(file)).toEqual(['Коваль Саша', 'Саша Коваль']);
    });

    it('should add a form to each language run, except one the note lists for another language', () => {
      settings.titleNamePatterns = [['firstName', 'lastName']];
      const file = createNote('Alpha.md', '---\nlastName: {Майзліш: [uk], Майзлиш: [ru]}\nfirstName: {Олександр: [uk], Александр: [ru]}\n---\n');

      expect(readCommonAliasNames(file)).toEqual(['Саша Майзліш', 'Саша Майзлиш']);
    });

    it('should leave the file name of a pattern alone, which is no name part', () => {
      settings.titleNamePatterns = [['distro', 'file.basename']];
      const file = createNote('Саша.md', '---\ndistro: Ubuntu\n---\n');

      expect(readCommonAliasNames(file)).toEqual([]);
    });

    it('should answer with nothing without groups, without patterns, for a note without properties and while the module is off', () => {
      const file = createNote('Alpha.md', '---\nlastName: Майзліш\nfirstName: Олександр\n---\n');
      expect(readCommonAliasNames(createNote('Beta.md'))).toEqual([]);

      settings.commonAliases = [[' ']];
      expect(readCommonAliasNames(file)).toEqual([]);

      settings.commonAliases = [['Олександр', 'Саша']];
      settings.titleNamePatterns = [];
      expect(readCommonAliasNames(file)).toEqual([]);

      settings.titleNamePatterns = [['firstName']];
      expect(readCommonAliasNames(file)).toEqual(['Саша']);
      settings.isTitlesModuleEnabled = false;
      expect(readCommonAliasNames(file)).toEqual([]);
    });

    it('should follow a change of the groups, and re-read a note only once it was invalidated', () => {
      const file = createNote('Notes/Alpha.md', '---\nfirstName: Олександр\n---\n');
      settings.titleNamePatterns = [['firstName']];
      settings.commonAliases = [['Олександр', 'Саша'], ['Іван', 'Ваня']];
      expect(readCommonAliasNames(file)).toEqual(['Саша']);

      settings.commonAliases = [['Олександр', 'Сашко'], ['Іван', 'Ваня']];
      expect(readCommonAliasNames(file)).toEqual(['Сашко']);

      const getFileCache = vi.spyOn(app.metadataCache, 'getFileCache').mockReturnValue(castTo({ frontmatter: { firstName: 'Іван' } }));
      expect(readCommonAliasNames(file)).toEqual(['Сашко']);
      expect(getFileCache).not.toHaveBeenCalled();

      titleIndex.invalidate('Notes/Alpha.md');
      expect(readCommonAliasNames(file)).toEqual(['Ваня']);

      getFileCache.mockReturnValue(castTo({ frontmatter: { firstName: 'Олександр' } }));
      titleIndex.invalidateSubtree('Notes');
      expect(readCommonAliasNames(file)).toEqual(['Сашко']);

      getFileCache.mockReturnValue(castTo({ frontmatter: { firstName: 'Іван' } }));
      titleIndex.clear();
      expect(readCommonAliasNames(file)).toEqual(['Ваня']);
    });
  });

  describe('getTitles', () => {
    it('should read the configured property', () => {
      const file = createNote('Alpha.md', '---\ntitle: The Real Name\n---\n');

      expect(readTitles(file)).toEqual(['The Real Name']);
    });

    it('should answer with nothing while the module is off', () => {
      const file = createNote('Alpha.md', '---\ntitle: The Real Name\n---\n');
      settings.isTitlesModuleEnabled = false;

      expect(readTitles(file)).toEqual([]);
    });

    it('should answer with nothing when no property is configured', () => {
      const file = createNote('Alpha.md', '---\ntitle: The Real Name\n---\n');
      settings.titlePropertyNames = [];

      expect(readTitles(file)).toEqual([]);
    });

    it('should answer with nothing for a note carrying no frontmatter at all', () => {
      const file = createNote('Alpha.md');

      expect(readTitles(file)).toEqual([]);
    });

    it('should answer with nothing for a note whose frontmatter lacks the property', () => {
      const file = createNote('Alpha.md', '---\nauthor: Someone\n---\n');

      expect(readTitles(file)).toEqual([]);
    });

    it('should read every configured property, in the order they were typed', () => {
      settings.titlePropertyNames = ['heading', 'title'];
      const file = createNote('Alpha.md', '---\ntitle: Second\nheading: First\n---\n');

      expect(readTitles(file)).toEqual(['First', 'Second']);
    });

    it('should read a list-valued property as several titles', () => {
      const file = createNote('Alpha.md', '---\ntitle:\n  - One\n  - Two\n---\n');

      expect(readTitles(file)).toEqual(['One', 'Two']);
    });

    it('should take an unquoted number as the text the user typed', () => {
      const file = createNote('Alpha.md', '---\ntitle: 2026\n---\n');

      expect(readTitles(file)).toEqual(['2026']);
    });

    it('should leave a value that is not a name anybody typed', () => {
      settings.titlePropertyNames = ['title', 'flag', 'nested', 'blank'];
      const file = createNote('Alpha.md', '---\ntitle: Kept\nflag: true\nnested:\n  key: value\nblank: "   "\n---\n');

      expect(readTitles(file)).toEqual(['Kept']);
    });

    it('should trim a title, and drop a repeat of one already read', () => {
      settings.titlePropertyNames = ['title', 'heading'];
      const file = createNote('Alpha.md', '---\ntitle: "  Same Name  "\nheading: SAME NAME\n---\n');

      expect(readTitles(file)).toEqual(['Same Name']);
    });

    it('should answer from the memo until something invalidates it', async () => {
      const file = createNote('Alpha.md', '---\ntitle: Before\n---\n');
      expect(readTitles(file)).toEqual(['Before']);

      await app.vault.modify(file, '---\ntitle: After\n---\n');
      expect(readTitles(file)).toEqual(['Before']);

      titleIndex.invalidate(file.path);
      expect(readTitles(file)).toEqual(['After']);
    });

    it('should drop the memo when the configured properties change', async () => {
      const file = createNote('Alpha.md', '---\ntitle: Before\n---\n');
      expect(readTitles(file)).toEqual(['Before']);

      await app.vault.modify(file, '---\ntitle: After\n---\n');
      settings.titlePropertyNames = ['title', 'heading'];

      expect(readTitles(file)).toEqual(['After']);
    });
  });

  describe('property paths', () => {
    it('should step into a nested mapping by a dotted path', () => {
      settings.titlePropertyNames = ['obj.key'];
      const file = createNote('Alpha.md', '---\nobj:\n  key: alpha\n---\n');

      expect(readTitles(file)).toEqual(['alpha']);
    });

    it('should prefer a key that holds the dot as written', () => {
      settings.titlePropertyNames = ['obj.key'];
      const file = createNote('Alpha.md', '---\nobj.key: literal\nobj:\n  key: nested\n---\n');

      expect(readTitles(file)).toEqual(['literal']);
    });

    it('should read nothing through a list, a scalar or a missing step', () => {
      settings.titlePropertyNames = ['list.key', 'scalar.key', 'obj.missing'];
      const file = createNote('Alpha.md', '---\nlist:\n  - key: a\nscalar: b\nobj:\n  key: c\n---\n');

      expect(readTitles(file)).toEqual([]);
    });

    it('should read a nested name part', () => {
      settings.titlePropertyNames = [];
      settings.titleNamePatterns = [['name.last', 'name.first']];
      const file = createNote('Alpha.md', '---\nname:\n  first: John\n  last: Smith\n---\n');

      expect(readTitles(file)).toEqual(['Smith John']);
    });
  });

  describe('alias properties listed by the note', () => {
    beforeEach(() => {
      settings.titlePropertyNames = [];
    });

    it('should name a note by the values of the properties it lists', () => {
      const file = createNote(
        'Alpha.md',
        dedent`
          ---
          documentId: 12345
          obj:
            key: alpha
          aliasProperties:
            - documentId
            - obj.key
          ---
        `
      );

      expect(readTitles(file)).toEqual(['12345', 'alpha']);
    });

    it('should read a single listed property written without a list', () => {
      const file = createNote('Alpha.md', '---\ndocumentId: "007"\naliasProperties: documentId\n---\n');

      expect(readTitles(file)).toEqual(['007']);
    });

    it('should give one name per item of a listed list-valued property', () => {
      const file = createNote('Alpha.md', '---\ncodes:\n  - A1\n  - B2\naliasProperties: [codes]\n---\n');

      expect(readTitles(file)).toEqual(['A1', 'B2']);
    });

    it('should follow the configured title properties, dropping a repeat', () => {
      settings.titlePropertyNames = ['title'];
      const file = createNote('Alpha.md', '---\ntitle: Same\nother: same\nnumber: 42\naliasProperties: [other, number]\n---\n');

      expect(readTitles(file)).toEqual(['Same', '42']);
    });

    it('should skip blanks, repeats, non-strings, missing properties and the key itself', () => {
      const file = createNote('Alpha.md', '---\ndocumentId: 1\naliasProperties: [" documentId ", documentId, "", 5, missing, aliasProperties]\n---\n');

      expect(readTitles(file)).toEqual(['1']);
    });

    it('should read the list under the configured key', () => {
      settings.aliasPropertiesPropertyName = 'nameProperties';
      const file = createNote('Alpha.md', '---\ndocumentId: 1\ncode: 2\naliasProperties: [documentId]\nnameProperties: [code]\n---\n');

      expect(readTitles(file)).toEqual(['2']);
    });

    it('should read no list when the key is empty', () => {
      settings.aliasPropertiesPropertyName = '  ';
      const file = createNote('Alpha.md', '---\ndocumentId: 1\naliasProperties: [documentId]\n---\n');

      expect(titleIndex.getTitleSources().aliasPropertiesPropertyName).toBe('');
      expect(readTitles(file)).toEqual([]);
    });

    it('should read no list while the module is off', () => {
      settings.isTitlesModuleEnabled = false;

      expect(titleIndex.getTitleSources().aliasPropertiesPropertyName).toBe('');
    });
  });

  describe('name patterns', () => {
    beforeEach(() => {
      settings.titlePropertyNames = [];
    });

    it('should drop the blanks and the repeats a free-text list collects', () => {
      settings.titleNamePatterns = [[' lastName ', '', 'firstName'], [], ['  '], ['lastName', 'firstName']];

      expect(titleIndex.getTitleNamePatterns()).toEqual([['lastName', 'firstName']]);
    });

    it('should answer with no patterns while the module is off', () => {
      settings.titleNamePatterns = [['lastName', 'firstName']];
      settings.isTitlesModuleEnabled = false;

      expect(titleIndex.getTitleNamePatterns()).toEqual([]);
    });

    it('should parse a settings line into a pattern', () => {
      expect(parseCommaSeparatedLines(['lastName, firstName , middleName', '', ' , ', 'firstName'])).toEqual([
        ['lastName', 'firstName', 'middleName'],
        ['firstName']
      ]);
    });

    it('should join plain parts with a space, skipping a missing one', () => {
      settings.titleNamePatterns = [['lastName', 'firstName', 'middleName'], ['firstName', 'lastName']];
      const file = createNote('Smith John.md', '---\nlastName: Smith\nfirstName: John\n---\n');

      expect(readTitles(file)).toEqual(['Smith John', 'John Smith']);
    });

    it('should follow the title properties, and drop a built name equal to a title', () => {
      settings.titlePropertyNames = ['title'];
      settings.titleNamePatterns = [['lastName', 'firstName'], ['firstName', 'lastName']];
      const file = createNote('Smith John.md', '---\ntitle: smith john\nlastName: Smith\nfirstName: John\n---\n');

      expect(readTitles(file)).toEqual(['smith john', 'John Smith']);
    });

    it('should multiply the forms of a list-valued part', () => {
      settings.titleNamePatterns = [['firstName', 'lastName']];
      const file = createNote('Smith Alex.md', '---\nlastName: Smith\nfirstName: [Alexander, Alex]\n---\n');

      expect(readTitles(file)).toEqual(['Alexander Smith', 'Alex Smith']);
    });

    it('should build once per language, never mixing two', () => {
      settings.titleNamePatterns = [['lastName', 'firstName', 'middleName'], ['firstName', 'lastName']];
      const file = createNote(
        'Naumov Michael.md',
        dedent`
          ---
          lastName: {Наумов: [ru, uk], Naumov: [en]}
          firstName: {Михайло: [uk], Михаил: [ru], Mykhailo: [en], Michael: [en]}
          middleName: {Євгенович: [uk], Евгеньевич: [ru]}
          ---\n
        `
      );

      expect(readTitles(file)).toEqual([
        'Наумов Михаил Евгеньевич',
        'Наумов Михайло Євгенович',
        'Naumov Mykhailo',
        'Naumov Michael',
        'Михайло Наумов',
        'Михаил Наумов',
        'Mykhailo Naumov',
        'Michael Naumov'
      ]);
    });

    it('should give a plain part to every language', () => {
      settings.titleNamePatterns = [['lastName', 'firstName']];
      const file = createNote('Bondar Alex.md', '---\nlastName: Bondar\nfirstName: {Oleksandr: en, Олександр: [uk]}\n---\n');

      expect(readTitles(file)).toEqual(['Bondar Oleksandr', 'Bondar Олександр']);
    });

    it('should skip a part with nothing in a language rather than borrow another language', () => {
      settings.titleNamePatterns = [['lastName', 'firstName']];
      const file = createNote('Bondar Alex.md', '---\nlastName: {Бондар: [uk]}\nfirstName: {Alex: [en]}\n---\n');

      expect(readTitles(file)).toEqual(['Бондар', 'Alex']);
    });

    it('should leave values that are not forms or languages', () => {
      settings.titleNamePatterns = [['lastName', 'firstName']];
      const file = createNote('Odd.md', '---\nlastName: {"  ": [en], Smith: [1, "  ", en]}\nfirstName: true\n---\n');

      expect(readTitles(file)).toEqual(['Smith']);
    });

    it('should build nothing for a note carrying none of the parts', () => {
      settings.titleNamePatterns = [['lastName', 'firstName']];
      const file = createNote('Alpha.md', '---\ntitle: Alpha\n---\n');

      expect(readTitles(file)).toEqual([]);
    });

    it('should join the file name of the note, without its extension', () => {
      settings.titleNamePatterns = [['distro', 'file.basename'], ['file.basename', 'distro']];
      const file = createNote('Linux/Firewall setup.md', '---\ndistro: [Ubuntu, Debian]\n---\n');

      expect(readTitles(file)).toEqual(['Ubuntu Firewall setup', 'Debian Firewall setup', 'Firewall setup Ubuntu', 'Firewall setup Debian']);
    });

    it('should give the file name to every language', () => {
      settings.titleNamePatterns = [['firstName', 'file.basename']];
      const file = createNote('2026.md', '---\nfirstName: {John: [en], Джон: [uk]}\n---\n');

      expect(readTitles(file)).toEqual(['John 2026', 'Джон 2026']);
    });

    it('should trim the file name, as it trims every other part', () => {
      settings.titleNamePatterns = [['distro', 'file.basename']];
      const file = createNote('Firewall .md', '---\ndistro: Ubuntu\n---\n');

      expect(readTitles(file)).toEqual(['Ubuntu Firewall']);
    });

    it('should build no name out of the file name alone', () => {
      settings.titleNamePatterns = [['distro', 'file.basename'], ['file.basename']];
      const file = createNote('Firewall setup.md', '---\nauthor: Someone\n---\n');

      expect(readTitles(file)).toEqual([]);
    });

    it('should read the file name even when the note has a property of that path', () => {
      settings.titleNamePatterns = [['distro', 'file.basename']];
      const nested = createNote('Nested.md', '---\ndistro: Ubuntu\nfile:\n  basename: From a property\n---\n');
      const literal = createNote('Literal.md', '---\ndistro: Ubuntu\nfile.basename: From a property\n---\n');

      expect(readTitles(nested)).toEqual(['Ubuntu Nested']);
      expect(readTitles(literal)).toEqual(['Ubuntu Literal']);
    });

    it('should keep reading that path as a property outside the patterns', () => {
      settings.titlePropertyNames = ['file.basename'];
      const file = createNote('Alpha.md', '---\nfile:\n  basename: From a property\n---\n');

      expect(readTitles(file)).toEqual(['From a property']);
    });

    it('should drop the memo when the patterns change', () => {
      const file = createNote('Smith John.md', '---\nlastName: Smith\nfirstName: John\n---\n');
      settings.titleNamePatterns = [['lastName', 'firstName']];
      expect(readTitles(file)).toEqual(['Smith John']);

      settings.titleNamePatterns = [['firstName', 'lastName']];

      expect(readTitles(file)).toEqual(['John Smith']);
    });
  });

  describe('maintenance', () => {
    it('should forget a whole subtree, and only that subtree', async () => {
      const inside = createNote('Folder/Inside.md', '---\ntitle: Before\n---\n');
      const outside = createNote('Folder Sibling/Outside.md', '---\ntitle: Before\n---\n');
      expect(readTitles(inside)).toEqual(['Before']);
      expect(readTitles(outside)).toEqual(['Before']);

      await app.vault.modify(inside, '---\ntitle: After\n---\n');
      await app.vault.modify(outside, '---\ntitle: After\n---\n');
      titleIndex.invalidateSubtree('Folder');

      expect(readTitles(inside)).toEqual(['After']);
      expect(readTitles(outside)).toEqual(['Before']);
    });

    it('should forget everything when cleared', async () => {
      const file = createNote('Alpha.md', '---\ntitle: Before\n---\n');
      expect(readTitles(file)).toEqual(['Before']);

      await app.vault.modify(file, '---\ntitle: After\n---\n');
      titleIndex.clear();

      expect(readTitles(file)).toEqual(['After']);
    });

    it('should ignore the invalidation of a path it never knew', () => {
      const file = createNote('Alpha.md', '---\ntitle: Kept\n---\n');
      expect(readTitles(file)).toEqual(['Kept']);

      titleIndex.invalidate('Never/Read.md');

      expect(readTitles(file)).toEqual(['Kept']);
    });
  });

  function createNote(path: string, content = ''): TFile {
    const lastSlashIndex = path.lastIndexOf('/');

    if (lastSlashIndex !== -1) {
      const folderPath = path.slice(0, lastSlashIndex);

      if (!app.vault.getFolderByPath(folderPath)) {
        app.vault.createFolderSync__(folderPath);
      }
    }

    return app.vault.createSync__(path, content);
  }

  function readCommonAliasNames(file: TFile): readonly string[] {
    return [...titleIndex.getCommonAliasNames([castTo<TFileOriginal>(file)]).values()].flat();
  }

  function readTitles(file: TFile): readonly string[] {
    return titleIndex.getTitles(castTo<TFileOriginal>(file));
  }
});
