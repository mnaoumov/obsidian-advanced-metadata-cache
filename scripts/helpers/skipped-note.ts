import type { TFile } from 'obsidian';

import { castTo } from '@mnaoumov/typescript-lib/object-utils';
import { vi } from 'vitest';

import { NoteReaderComponent } from '../../src/note-reader-component.ts';

/**
 * A note a busy vault did not let a module read.
 */
export interface SkippedNote {
  /**
   * Hands the note back to the module, as the reader does a minute later.
   */
  readonly handBack: () => Promise<void>;
}

interface NoteReaderInternals {
  readonly handleSkippedNote: (file: TFile) => Promise<void> | void;
}

/**
 * Makes the next read through any {@link NoteReaderComponent} skip its note.
 *
 * @returns The skipped note, to hand back once it was skipped.
 */
export function skipNextRead(): SkippedNote {
  let handBackImpl: (() => Promise<void> | void) | null = null;
  vi.spyOn(NoteReaderComponent.prototype, 'read').mockImplementationOnce(function skip(this: NoteReaderComponent, file: TFile): Promise<null> {
    handBackImpl = (): Promise<void> | void => castTo<NoteReaderInternals>(this).handleSkippedNote(file);
    return Promise.resolve(null);
  });
  return {
    async handBack(): Promise<void> {
      if (!handBackImpl) {
        throw new Error('No note was read.');
      }
      await handBackImpl();
    }
  };
}
