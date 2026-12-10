/**
 * @file
 *
 * The writing half of the opt-in in-note heading anchor (see `heading-anchors.ts`): after the `headings` module records
 * a parse of an opted-in note, the note is queued, and written once it is not being edited, so the user's typing never
 * races a rewrite.
 *
 * A note is opted in by the `headingAnchorFolders` setting, or by carrying the `advanced-metadata-cache.headings`
 * property itself. The write is two steps: the anchor lines through `vault.process`, only while the text is still the
 * text the index recorded (any other text is a newer parse, which queues the note again), then the `created` map
 * through `processFrontMatter`. Writing an anchor stamps nothing as modified, because the snapshot hashes leave the
 * anchor lines out, and a note already up to date is not written at all, so the `changed` a write causes ends the
 * cycle.
 */

import type {
  App,
  TFile
} from 'obsidian';

import { ComponentEx } from '@mnaoumov/obsidian-lib/components/component-ex';
import { invokeAsyncSafely } from '@mnaoumov/typescript-lib/async';
import { MarkdownView } from 'obsidian';

import type { PluginSettingsComponent } from '../../plugin-settings-component.ts';
import type { HeadingTimesIndex } from './heading-times-index.ts';

import {
  getAnchoredHeadings,
  HEADING_ANCHORS_HEADINGS_KEY,
  HEADING_ANCHORS_PROPERTY_NAME,
  planHeadingAnchorWrite
} from './heading-anchors.ts';

/**
 * How often the queued notes are looked at.
 */
export const HEADING_ANCHORS_CHECK_INTERVAL_IN_MILLISECONDS = 5000;

/**
 * How long a note open in an editor must go unchanged before it is written: long enough that nobody is mid-sentence.
 * A note not open in an editor is written at the next check.
 */
export const HEADING_ANCHORS_QUIET_IN_MILLISECONDS = 30_000;

interface HeadingAnchorsComponentConstructorParams {
  readonly app: App;
  readonly headingTimesIndex: HeadingTimesIndex;
  readonly pluginSettingsComponent: PluginSettingsComponent;
}

interface HeadingAnchorsComponentQueueParams {
  readonly content: string;
  readonly file: TFile;
  readonly frontmatter: unknown;
  readonly time: number;
}

interface PendingWrite {
  readonly changedAt: number;
  readonly content: string;
}

/**
 * Writes heading anchors into opted-in notes. A child of the `headings` module's component, so it lives exactly as long
 * as the index is kept current.
 */
export class HeadingAnchorsComponent extends ComponentEx {
  private readonly app: App;
  private readonly headingTimesIndex: HeadingTimesIndex;
  private readonly pending = new Map<string, PendingWrite>();
  private readonly pluginSettingsComponent: PluginSettingsComponent;

  public constructor(params: HeadingAnchorsComponentConstructorParams) {
    super();
    this.app = params.app;
    this.headingTimesIndex = params.headingTimesIndex;
    this.pluginSettingsComponent = params.pluginSettingsComponent;
  }

  /**
   * Whether a note's headings are written into it.
   *
   * @param path - The note's vault-relative path.
   * @param frontmatter - Its properties.
   * @returns Whether it is opted in.
   */
  public isOptedIn(path: string, frontmatter: unknown): boolean {
    return getAnchoredHeadings(frontmatter) !== null || this.pluginSettingsComponent.settings.headingAnchorFolders.some((folder) => isInFolder(path, folder));
  }

  public override onload(): void {
    super.onload();
    this.registerInterval(window.setInterval(() => {
      this.flush(Date.now());
    }, HEADING_ANCHORS_CHECK_INTERVAL_IN_MILLISECONDS));
  }

  public override onunload(): void {
    this.pending.clear();
    super.onunload();
  }

  /**
   * Queues an opted-in note after a parse of it was recorded, replacing an older queued parse.
   *
   * @param params - The note, the content recorded, its properties and the time of the parse.
   */
  public queue(params: HeadingAnchorsComponentQueueParams): void {
    const { content, file, frontmatter, time } = params;
    if (!this.isOptedIn(file.path, frontmatter)) {
      this.pending.delete(file.path);
      return;
    }

    this.pending.set(file.path, { changedAt: time, content });
  }

  /**
   * Writes every queued note that is not being edited.
   *
   * @param now - The current time.
   */
  private flush(now: number): void {
    for (const [path, pendingWrite] of this.pending) {
      if (this.isOpenInEditor(path) && now - pendingWrite.changedAt < HEADING_ANCHORS_QUIET_IN_MILLISECONDS) {
        continue;
      }

      this.pending.delete(path);
      invokeAsyncSafely(() => this.write(path, pendingWrite.content));
    }
  }

  private isOpenInEditor(path: string): boolean {
    return this.app.workspace.getLeavesOfType('markdown').some((leaf) => leaf.view instanceof MarkdownView && leaf.view.file?.path === path && leaf.view.getMode() === 'source');
  }

  private async write(path: string, content: string): Promise<void> {
    const file = this.app.vault.getFileByPath(path);
    const note = this.headingTimesIndex.get(path);
    if (!file || !note || this.isUnloaded()) {
      return;
    }

    const frontmatter = this.app.metadataCache.getFileCache(file)?.frontmatter;
    const plan = planHeadingAnchorWrite({
      content,
      existingHeadings: getAnchoredHeadings(frontmatter),
      targets: note.headings.map((heading) => ({ created: heading.created, id: heading.id, line: heading.line }))
    });
    if (!plan) {
      return;
    }

    if (plan.content !== null) {
      const nextContent = plan.content;
      let isWritten = false as boolean;
      await this.app.vault.process(file, (data) => {
        if (data !== content) {
          return data;
        }
        isWritten = true;
        return nextContent;
      });
      if (!isWritten) {
        return;
      }
    }

    const headings = plan.headings;
    if (headings !== null && !this.isUnloaded()) {
      await this.app.fileManager.processFrontMatter(file, (properties: Record<string, unknown>) => {
        const pluginData = properties[HEADING_ANCHORS_PROPERTY_NAME];
        const nextPluginData = typeof pluginData === 'object' && pluginData !== null && !Array.isArray(pluginData) ? pluginData as Record<string, unknown> : {};
        nextPluginData[HEADING_ANCHORS_HEADINGS_KEY] = headings;
        properties[HEADING_ANCHORS_PROPERTY_NAME] = nextPluginData;
      });
    }
  }
}

/**
 * Whether a path is inside a folder of the setting. `/` is the whole vault, and blank entries match nothing.
 *
 * @param path - The note's vault-relative path.
 * @param folder - The folder as written in the setting.
 * @returns Whether the note is in it.
 */
export function isInFolder(path: string, folder: string): boolean {
  const normalized = folder.trim().replaceAll(/^\/+|\/+$/g, '');
  if (folder.trim() === '/') {
    return true;
  }
  if (normalized === '') {
    return false;
  }
  return path.startsWith(`${normalized}/`);
}
