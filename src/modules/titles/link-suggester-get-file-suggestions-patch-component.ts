/**
 * @file
 *
 * Offers a note by its common aliases in the `[[` autocomplete.
 */

import type {
  FileSuggest,
  FileSuggestManager
} from '@obsidian-typings/obsidian-public-latest';
import type {
  App,
  SearchResult,
  TFile
} from 'obsidian';

import { MonkeyAroundComponent } from '@mnaoumov/obsidian-lib/components/monkey-around-component';
import { trimMarkdownExtension } from '@mnaoumov/obsidian-lib/file-system';

import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';
import type { TitleIndex } from './title-index.ts';

import { findCommonAliasMatches } from './common-aliases.ts';

interface LinkSuggesterGetFileSuggestionsPatchComponentConstructorParams {
  readonly app: App;
  readonly pluginSettingsComponent: PluginSettingsComponent;
  readonly titleIndex: TitleIndex;
}

/**
 * A file or alias the autocomplete offers, in the shape Obsidian 1.16.2 builds and renders.
 */
interface LinkSuggesterItem extends SearchResult {
  readonly alias?: string;
  readonly downranked?: boolean;
  readonly file?: null | TFile;
  readonly path: string;
  readonly type: string;
}

/**
 * Adds the notes found by a common alias to what the `[[` autocomplete found.
 *
 * The names are added here, where the query is known, and not to the array `getLinkSuggestions()` answers with, because
 * Obsidian matches every entry of that array on its own: a note would be listed once per form and pattern, and an empty
 * `[[` would list them all. Each item has the shape Obsidian gives an alias, so accepting one writes
 * `[[Notes/foo|Sasha Smith]]`. Obsidian's caller sorts the answer by score.
 *
 * It follows `shouldOfferTitlesInLinkSuggestions`, and the two modules that setting needs, since a user who did not ask
 * for titles there did not ask for guesses either. An empty query stays Obsidian's.
 *
 * The patch sits on the prototype of the suggester's manager, which the editor shares with the property values, so both
 * get the names.
 */
export class LinkSuggesterGetFileSuggestionsPatchComponent extends MonkeyAroundComponent {
  private readonly app: App;
  private readonly pluginSettingsComponent: PluginSettingsComponent;
  private readonly titleIndex: TitleIndex;

  public constructor(params: LinkSuggesterGetFileSuggestionsPatchComponentConstructorParams) {
    super();
    this.app = params.app;
    this.pluginSettingsComponent = params.pluginSettingsComponent;
    this.titleIndex = params.titleIndex;
  }

  public override onload(): void {
    const suggestManager = this.app.workspace.editorSuggest.suggests
      .map((suggest) => (suggest as Partial<FileSuggest<unknown>>).suggestManager)
      .find((manager) => typeof manager?.getFileSuggestions === 'function');

    if (!suggestManager) {
      return;
    }

    this.registerMethodPatch({
      $object: Object.getPrototypeOf(suggestManager) as FileSuggestManager,
      methodName: 'getFileSuggestions',
      patchHandler: async ({ fallback, originalArguments: [runner, query] }) => {
        const items = await fallback();

        // The next key press cancels a search, and Obsidian then throws its answer away.
        return runner.isCancelled() ? items : [...items, ...this.getCommonAliasItems(query, items as LinkSuggesterItem[])];
      }
    });
  }

  private getCommonAliasItems(query: string, items: readonly LinkSuggesterItem[]): LinkSuggesterItem[] {
    const { isNamesModuleEnabled, shouldOfferTitlesInLinkSuggestions } = this.pluginSettingsComponent.settings;

    if (!query.trim() || !isNamesModuleEnabled || !shouldOfferTitlesInLinkSuggestions) {
      return [];
    }

    const commonAliasMatches = findCommonAliasMatches({
      app: this.app,
      files: this.app.vault.getFiles(),
      foundFiles: items.map((item) => ({ file: item.file ?? null, score: item.score })),
      query,
      titleIndex: this.titleIndex
    });

    return commonAliasMatches.map(({ alias, file, isDownranked, match }) => ({
      alias,
      downranked: isDownranked,
      file,
      matches: match.matches,
      path: trimMarkdownExtension(file),
      score: match.score,
      type: 'alias'
    }));
  }
}
