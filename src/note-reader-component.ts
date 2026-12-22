/**
 * @file
 *
 * Reads notes for the indexes that build themselves in the background, on a vault that may be too busy to answer.
 *
 * Obsidian gives up on a file operation after a while and rejects it with `File system operation timed out.`. One such
 * read must not end a pass over the whole vault, so it is retried, and a note that keeps timing out is skipped and
 * handed back a minute later.
 */

import type {
  App,
  TFile
} from 'obsidian';

import { ComponentEx } from '@mnaoumov/obsidian-lib/components/component-ex';
import {
  isFileSystemTimeoutError,
  retryOnFileSystemTimeout
} from '@mnaoumov/obsidian-lib/file-system-timeout';
import { invokeAsyncSafely } from '@mnaoumov/typescript-lib/async';

/**
 * How long a skipped note waits before it is handed back.
 */
export const SKIPPED_NOTES_DELAY_IN_MILLISECONDS = 60_000;

interface NoteReaderComponentConstructorParams {
  readonly app: App;

  /**
   * Handles a skipped note again, usually by reading it through the same reader.
   *
   * @param file - The note, still in the vault.
   */
  readonly handleSkippedNote: (file: TFile) => Promise<void> | void;
}

/**
 * Reads notes while loaded. Its owner adds it as a child before the first read.
 */
export class NoteReaderComponent extends ComponentEx {
  private readonly app: App;
  private readonly handleSkippedNote: (file: TFile) => Promise<void> | void;
  private isActive = false;
  private readonly skippedNotes = new Set<TFile>();
  private timeoutId: null | number = null;

  public constructor(params: NoteReaderComponentConstructorParams) {
    super();
    this.app = params.app;
    this.handleSkippedNote = params.handleSkippedNote;
  }

  public override onload(): void {
    super.onload();
    this.isActive = true;
  }

  public override onunload(): void {
    this.isActive = false;
    this.skippedNotes.clear();
    if (this.timeoutId !== null) {
      window.clearTimeout(this.timeoutId);
      this.timeoutId = null;
    }
    super.onunload();
  }

  /**
   * Reads a note, waiting out a busy vault.
   *
   * @param file - The note.
   * @returns Its text, or `null` when the vault stayed busy through every retry and the note was skipped for now.
   */
  public async read(file: TFile): Promise<null | string> {
    try {
      return await retryOnFileSystemTimeout({
        operationFunction: () => this.app.vault.cachedRead(file),
        operationName: `Read '${file.path}'`
      });
    } catch (error) {
      if (!isFileSystemTimeoutError(error)) {
        throw error;
      }
      this.skip(file);
      return null;
    }
  }

  private async handleSkippedNotes(): Promise<void> {
    const files = [...this.skippedNotes];
    this.skippedNotes.clear();
    for (const file of files) {
      if (this.isActive && this.app.vault.getFileByPath(file.path) === file) {
        await this.handleSkippedNote(file);
      }
    }
  }

  private skip(file: TFile): void {
    if (!this.isActive) {
      return;
    }
    this.skippedNotes.add(file);
    this.timeoutId ??= window.setTimeout(() => {
      this.timeoutId = null;
      invokeAsyncSafely(() => this.handleSkippedNotes());
    }, SKIPPED_NOTES_DELAY_IN_MILLISECONDS);
  }
}
