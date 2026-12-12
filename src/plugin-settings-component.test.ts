import type { DataHandler } from '@mnaoumov/obsidian-lib/data-handler';
import type { PluginEventSource } from '@mnaoumov/obsidian-lib/plugin/plugin-event-source';

import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import {
  describe,
  expect,
  it
} from 'vitest';

import { PluginSettingsComponent } from './plugin-settings-component.ts';
import { PluginSettings } from './plugin-settings.ts';

describe('PluginSettingsComponent', () => {
  it('should create with PluginSettings class', () => {
    const dataHandler = strictProxy<DataHandler>({});
    const pluginEventSource = strictProxy<PluginEventSource>({});

    const component = new PluginSettingsComponent({
      dataHandler,
      pluginEventSource
    });

    expect(component.settings).toBeInstanceOf(PluginSettings);
  });

  it('should refuse a hidden plugin data folder and accept a visible one', async () => {
    const component = new PluginSettingsComponent({
      dataHandler: strictProxy<DataHandler>({}),
      pluginEventSource: strictProxy<PluginEventSource>({})
    });
    const settings = new PluginSettings();

    settings.pluginDataFolder = 'Meta/.sync';
    const hidden = await component.validate(settings);
    expect(hidden.pluginDataFolder).toContain('hidden');

    settings.pluginDataFolder = 'Meta/Sync';
    const visible = await component.validate(settings);
    expect(visible.pluginDataFolder).toBeUndefined();
  });

  it('should refuse a heading anchor entry that does not compile and an unknown path syntax', async () => {
    const component = createComponent();
    const settings = new PluginSettings();

    settings.headingAnchorFolders = ['Notes', 'Bad['];
    settings.headingAnchorPathSyntaxVersion = 1;
    const invalid = await component.validate(settings);
    expect(invalid.headingAnchorFolders).toContain('Bad[');
    expect(invalid.headingAnchorPathSyntaxVersion).toContain('unknown syntax');

    settings.headingAnchorFolders = ['/', 'Journal/**/*.md'];
    settings.headingAnchorPathSyntaxVersion = 2;
    const valid = await component.validate(settings);
    expect(valid.headingAnchorFolders).toBeUndefined();
    expect(valid.headingAnchorPathSyntaxVersion).toBeUndefined();
  });

  it('should convert heading anchor folders saved before the PathSettings syntax', async () => {
    const component = createComponent();
    const record: Record<string, unknown> = { headingAnchorFolders: ['/Notes/', ' / ', ' ', 'A*'] };

    await component.callOnLoadRecord(record);

    expect(record).toStrictEqual({
      headingAnchorFolders: ['Notes', '/', String.raw`A\*`],
      headingAnchorPathSyntaxVersion: 2
    });
  });

  it('should leave heading anchor entries alone once saved in the PathSettings syntax', async () => {
    const component = createComponent();
    const record: Record<string, unknown> = { headingAnchorFolders: ['A*'], headingAnchorPathSyntaxVersion: 2 };

    await component.callOnLoadRecord(record);

    expect(record).toStrictEqual({ headingAnchorFolders: ['A*'], headingAnchorPathSyntaxVersion: 2 });
  });

  it('should only stamp the syntax version on a record with no readable heading anchor folders', async () => {
    const component = createComponent();
    const record: Record<string, unknown> = { headingAnchorFolders: 'Notes' };

    await component.callOnLoadRecord(record);

    expect(record).toStrictEqual({ headingAnchorFolders: 'Notes', headingAnchorPathSyntaxVersion: 2 });
  });
});

class TestPluginSettingsComponent extends PluginSettingsComponent {
  public async callOnLoadRecord(record: Record<string, unknown>): Promise<void> {
    await this.onLoadRecord(record);
  }
}

function createComponent(): TestPluginSettingsComponent {
  return new TestPluginSettingsComponent({
    dataHandler: strictProxy<DataHandler>({}),
    pluginEventSource: strictProxy<PluginEventSource>({})
  });
}
