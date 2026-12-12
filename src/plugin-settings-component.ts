import type { DataHandler } from '@mnaoumov/obsidian-lib/data-handler';
import type { PluginEventSource } from '@mnaoumov/obsidian-lib/plugin/plugin-event-source';
import type { GenericObject } from '@mnaoumov/typescript-lib/type-guards';

import { PluginSettingsComponentBase } from '@mnaoumov/obsidian-lib/components/plugin-settings-component';
import { pathsValidator } from '@mnaoumov/obsidian-lib/path-settings';

import {
  convertLegacyHeadingAnchorFolder,
  HEADING_ANCHOR_PATH_SYNTAX_VERSION
} from './modules/headings/heading-anchor-paths.ts';
import { validatePluginDataFolder } from './persistence/storage-paths.ts';
import { PluginSettings } from './plugin-settings.ts';

interface PluginSettingsComponentConstructorParams {
  readonly dataHandler: DataHandler;
  readonly pluginEventSource: PluginEventSource;
}

export class PluginSettingsComponent extends PluginSettingsComponentBase<PluginSettings> {
  public constructor(params: PluginSettingsComponentConstructorParams) {
    super({
      ...params,
      pluginSettingsClass: PluginSettings
    });
  }

  /**
   * Converts `headingAnchorFolders` saved as plain folder names before it took the `PathSettings` syntax, so each
   * entry keeps its meaning.
   *
   * @param record - The record as loaded.
   */
  protected override async onLoadRecord(record: GenericObject): Promise<void> {
    await super.onLoadRecord(record);
    if (record['headingAnchorPathSyntaxVersion'] !== undefined) {
      return;
    }
    const headingAnchorFolders = record['headingAnchorFolders'];
    if (Array.isArray(headingAnchorFolders) && headingAnchorFolders.every((entry) => typeof entry === 'string')) {
      record['headingAnchorFolders'] = headingAnchorFolders.map((entry) => convertLegacyHeadingAnchorFolder(entry)).filter((entry) => entry !== null);
    }
    record['headingAnchorPathSyntaxVersion'] = HEADING_ANCHOR_PATH_SYNTAX_VERSION;
  }

  protected override registerValidators(): void {
    super.registerValidators();
    this.registerValidator('headingAnchorFolders', (value) => pathsValidator(value));
    this.registerValidator(
      'headingAnchorPathSyntaxVersion',
      (value) => value === HEADING_ANCHOR_PATH_SYNTAX_VERSION ? undefined : 'Saved heading anchor paths are in an unknown syntax.'
    );
    this.registerValidator('pluginDataFolder', (value) => validatePluginDataFolder(value) ?? undefined);
  }
}
