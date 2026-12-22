import type { App } from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import {
  describe,
  expect,
  it,
  vi
} from 'vitest';

import { refreshOpenBases } from './open-bases-refresh.ts';

describe('refreshOpenBases', () => {
  it('should run the query of every bases leaf whose controller has the expected shape again', () => {
    const controller = {
      queryState: '{"filter":"x"}',
      update: vi.fn(() => {
        expect(controller.queryState).toBe('');
      })
    };
    const getLeavesOfType = vi.fn(() => [
      { view: { controller } },
      { view: {} },
      { view: { controller: { queryState: '' } } },
      { view: { controller: null } }
    ]);

    expect(refreshOpenBases(castTo<App>({ workspace: { getLeavesOfType } }))).toBe(1);
    expect(getLeavesOfType).toHaveBeenCalledWith('bases');
    expect(controller.update).toHaveBeenCalledOnce();
  });
});
