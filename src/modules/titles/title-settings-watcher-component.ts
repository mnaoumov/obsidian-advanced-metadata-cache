import { ComponentEx } from '@mnaoumov/obsidian-lib/components/component-ex';

import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';
import type { TitleIndex } from './title-index.ts';

interface TitleSettingsWatcherComponentConstructorParams {
  readonly pluginSettingsComponent: PluginSettingsComponent;
  readonly titleIndex: TitleIndex;
}

/**
 * Tells the {@link TitleIndex}'s listeners when the settings change what it answers, which no vault event says.
 *
 * Owned by the plugin and not by the `Titles` module, because the module being switched on or off is itself such a
 * change, and a listener has to hear of both.
 */
export class TitleSettingsWatcherComponent extends ComponentEx {
  private readonly pluginSettingsComponent: PluginSettingsComponent;
  private settingsKey = '';
  private readonly titleIndex: TitleIndex;

  public constructor(params: TitleSettingsWatcherComponentConstructorParams) {
    super();

    this.pluginSettingsComponent = params.pluginSettingsComponent;
    this.titleIndex = params.titleIndex;
  }

  public override onload(): void {
    this.settingsKey = this.titleIndex.getSettingsKey();

    // A `data.json` read from the disk, at startup or after another device wrote it, raises `loadSettings` alone.
    const eventRefs = [
      this.pluginSettingsComponent.on('loadSettings', () => {
        this.handleSettingsChange();
      }),
      this.pluginSettingsComponent.on('saveSettings', () => {
        this.handleSettingsChange();
      })
    ];
    this.register(() => {
      for (const eventRef of eventRefs) {
        this.pluginSettingsComponent.offref(eventRef);
      }
    });
  }

  private handleSettingsChange(): void {
    const settingsKey = this.titleIndex.getSettingsKey();

    if (this.settingsKey === settingsKey) {
      return;
    }

    this.settingsKey = settingsKey;
    this.titleIndex.notify();
  }
}
