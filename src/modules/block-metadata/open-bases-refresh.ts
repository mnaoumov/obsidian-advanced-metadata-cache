/**
 * @file
 *
 * Makes every open Bases view evaluate its query again.
 *
 * Bases keeps each row's formula results until the row's note is scanned again. An edit to a note scans it again on
 * its own, after the `changed` that updated the block metadata index, so a per-note change needs nothing here. The end
 * of the startup build and switching the module off change every answer with no event on any note, and only a new run
 * of the query picks that up.
 *
 * Obsidian offers no public way to ask for that, so this reaches a `bases` leaf's controller, which is internal and is
 * checked for shape before it is used: a controller that does not look as expected is left alone. A base embedded in
 * a note is not reached, and catches up on the next edit of a note it lists or when it is rendered again.
 */

import type { App } from 'obsidian';

/**
 * The part of Obsidian's internal Bases controller this file uses: `update` runs the query again when its remembered
 * query state differs from the current one, so clearing the state forces the run.
 */
interface BasesController {
  // eslint-disable-next-line typescript-dev-toolkit/readonly-interface-members -- Cleared here to force a new run of the query.
  queryState: null | string;
  readonly update: () => void;
}

/**
 * Runs the query of every open `bases` leaf again.
 *
 * @param app - The app.
 * @returns How many views were refreshed.
 */
export function refreshOpenBases(app: App): number {
  let count = 0;
  for (const leaf of app.workspace.getLeavesOfType('bases')) {
    const controller: unknown = (leaf.view as Partial<Record<'controller', unknown>>).controller;
    if (!isBasesController(controller)) {
      continue;
    }
    controller.queryState = '';
    controller.update();
    count++;
  }
  return count;
}

function isBasesController(value: unknown): value is BasesController {
  return typeof value === 'object' && value !== null && 'queryState' in value && 'update' in value && typeof value.update === 'function';
}
