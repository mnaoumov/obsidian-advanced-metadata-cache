import type { AsyncEventRef } from '@mnaoumov/typescript-lib/async-events';
import type { App as AppOriginal } from 'obsidian';
import type { Mock } from 'vitest';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { App } from 'obsidian-test-mocks/obsidian';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';
import type { TitlesChangedListener } from './title-index.ts';

import { PluginSettings } from '../../plugin-settings.ts';
import { TitleIndex } from './title-index.ts';
import { TitleSettingsWatcherComponent } from './title-settings-watcher-component.ts';

interface EventRefWithCallback {
  readonly settingsCallback: () => void;
}

describe('TitleSettingsWatcherComponent', () => {
  let callbacks: Map<string, () => void>;
  let component: TitleSettingsWatcherComponent;
  let listener: Mock<TitlesChangedListener>;
  let settings: PluginSettings;

  beforeEach(() => {
    callbacks = new Map<string, () => void>();
    settings = new PluginSettings();
    settings.isTitlesModuleEnabled = true;
    settings.titlePropertyNames = ['title'];
    settings.titleNamePatterns = [['lastName', 'firstName']];
    settings.commonAliases = [['Alexander', 'Alex']];

    const pluginSettingsComponent = strictProxy<PluginSettingsComponent>({
      offref: (eventRef: AsyncEventRef): void => {
        for (const [name, callback] of callbacks) {
          if (callback === castTo<EventRefWithCallback>(eventRef).settingsCallback) {
            callbacks.delete(name);
          }
        }
      },
      on: vi.fn((name: string, settingsCallback: () => void) => {
        callbacks.set(name, settingsCallback);
        return castTo<AsyncEventRef>({ settingsCallback });
      }),
      settings
    });
    const titleIndex = new TitleIndex({ app: castTo<AppOriginal>(App.createConfigured__()), pluginSettingsComponent });
    listener = vi.fn<TitlesChangedListener>();
    titleIndex.onChange(listener);

    component = new TitleSettingsWatcherComponent({ pluginSettingsComponent, titleIndex });
    component.load();
  });

  it.each([
    {
      change: (): void => {
        settings.titlePropertyNames = ['title', 'caption'];
      },
      name: 'the title properties'
    },
    {
      change: (): void => {
        settings.titleNamePatterns = [['firstName', 'lastName']];
      },
      name: 'the name patterns'
    },
    {
      change: (): void => {
        settings.aliasPropertiesPropertyName = 'otherProperties';
      },
      name: 'the key under which a note lists its own title properties'
    },
    {
      change: (): void => {
        settings.commonAliases = [['Alexander', 'Sasha']];
      },
      name: 'the common aliases'
    },
    {
      change: (): void => {
        settings.isTitlesModuleEnabled = false;
      },
      name: 'the module being on'
    }
  ])('should tell once that the titles changed after a save changed $name', ({ change }) => {
    change();
    callbacks.get('saveSettings')?.();
    callbacks.get('saveSettings')?.();

    expect(listener.mock.calls).toEqual([[null]]);
  });

  it('should tell of settings read from the disk, which are never saved here', () => {
    settings.titlePropertyNames = ['caption'];
    callbacks.get('loadSettings')?.();

    expect(listener.mock.calls).toEqual([[null]]);
  });

  it('should tell of the module being switched back on', () => {
    settings.isTitlesModuleEnabled = false;
    callbacks.get('saveSettings')?.();
    settings.isTitlesModuleEnabled = true;
    callbacks.get('saveSettings')?.();

    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('should stay silent after a save that changes no name, so a consumer does not read the vault again for nothing', () => {
    settings.isHeadingsModuleEnabled = !settings.isHeadingsModuleEnabled;
    settings.titlePropertyNames = ['title', ' '];
    callbacks.get('saveSettings')?.();
    expect(listener).not.toHaveBeenCalled();

    // Common aliases are words for name patterns to use, and there are no patterns left here.
    settings.titleNamePatterns = [];
    callbacks.get('saveSettings')?.();
    listener.mockClear();
    settings.commonAliases = [];
    callbacks.get('saveSettings')?.();
    expect(listener).not.toHaveBeenCalled();
  });

  it('should stop listening once unloaded', () => {
    component.unload();

    expect([...callbacks.keys()]).toEqual([]);
  });
});
