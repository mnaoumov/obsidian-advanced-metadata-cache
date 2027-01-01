import { AsyncEvents } from '@mnaoumov/typescript-lib/async-events';
import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { strictProxy } from '@mnaoumov/typescript-test-toolkit/strict-proxy';
import { Component } from 'obsidian';
import {
  beforeEach,
  describe,
  expect,
  it,
  vi
} from 'vitest';

import type { PluginSettingsComponent } from './plugin-settings-component.ts';

import { registerSettingsChangeHandler } from './settings-change.ts';

describe('registerSettingsChangeHandler', () => {
  let component: Component;
  let events: AsyncEvents;
  const handler = vi.fn();

  beforeEach(() => {
    handler.mockReset();
    events = new AsyncEvents();
    component = new Component();
    component.load();
    registerSettingsChangeHandler({
      component,
      handler,
      pluginSettingsComponent: strictProxy<PluginSettingsComponent>({
        offref: events.offref.bind(events),
        on: castTo<PluginSettingsComponent['on']>(events.on.bind(events))
      })
    });
  });

  it.each(['saveSettings', 'loadSettings'])('should follow %s until the component is unloaded', async (eventName) => {
    await events.triggerAsync(eventName);
    expect(handler).toHaveBeenCalledOnce();

    component.unload();
    await events.triggerAsync(eventName);
    expect(handler).toHaveBeenCalledOnce();
  });
});
