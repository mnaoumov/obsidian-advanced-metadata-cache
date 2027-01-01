/**
 * @file
 *
 * One way to follow the settings, whoever changed them.
 *
 * `PluginSettingsComponentBase` raises `saveSettings` for a change made on this device, and `loadSettings` alone for a
 * `data.json` read from the disk: at startup, and after Obsidian Sync or another sync tool brought the settings of
 * another device. A listener of `saveSettings` alone keeps running under the old settings until the plugin is loaded
 * again, so nothing here listens to either event directly.
 */

import type { Component } from 'obsidian';

import type { PluginSettingsComponent } from './plugin-settings-component.ts';

interface RegisterSettingsChangeHandlerParams {
  /**
   * The component whose unload ends the listening.
   */
  readonly component: Component;

  /**
   * Called after the settings were saved or read again. Neither event says that anything the handler cares about
   * changed, so the handler compares what it uses with what it used before.
   */
  readonly handler: () => void;

  readonly pluginSettingsComponent: PluginSettingsComponent;
}

/**
 * Calls a handler each time the settings may have changed, from this device or from outside.
 *
 * @param params - The parameters.
 */
export function registerSettingsChangeHandler(params: RegisterSettingsChangeHandlerParams): void {
  const { component, handler, pluginSettingsComponent } = params;
  const eventRefs = [
    pluginSettingsComponent.on('loadSettings', () => {
      handler();
    }),
    pluginSettingsComponent.on('saveSettings', () => {
      handler();
    })
  ];
  component.register(() => {
    for (const eventRef of eventRefs) {
      pluginSettingsComponent.offref(eventRef);
    }
  });
}
