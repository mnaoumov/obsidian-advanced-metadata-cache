import type { PluginNoticeComponent } from '@mnaoumov/obsidian-lib/components/plugin-notice-component';
import type { PluginSettingsTabBaseConstructorParams } from '@mnaoumov/obsidian-lib/plugin/plugin-settings-tab';
import type { SettingDefinitionItem } from 'obsidian';

import { rerenderPreviews } from '@mnaoumov/obsidian-lib/markdown-view';
import { PluginSettingsTabBase } from '@mnaoumov/obsidian-lib/plugin/plugin-settings-tab';
import {
  convertAsyncToSync,
  invokeAsyncSafely
} from '@mnaoumov/typescript-lib/async';

import type { PluginDataSync } from './persistence/plugin-data-sync.ts';
import type { PluginSettings } from './plugin-settings.ts';

import { BLOCK_METADATA_LANGUAGE } from './modules/block-metadata/block-metadata-parser.ts';
import { parseCommaSeparatedLines } from './modules/titles/title-index.ts';

interface PluginSettingsTabConstructorParams extends PluginSettingsTabBaseConstructorParams<PluginSettings> {
  readonly pluginDataSync: PluginDataSync;
  readonly pluginNoticeComponent: PluginNoticeComponent;
}

export class PluginSettingsTab extends PluginSettingsTabBase<PluginSettings> {
  private readonly pluginDataSync: PluginDataSync;
  private readonly pluginNoticeComponent: PluginNoticeComponent;

  public constructor(params: PluginSettingsTabConstructorParams) {
    super(params);
    this.pluginDataSync = params.pluginDataSync;
    this.pluginNoticeComponent = params.pluginNoticeComponent;
  }

  protected override getSettingDefinitionItems(): SettingDefinitionItem[] {
    return [
      this.settingEx({
        desc: 'Whether to index backlinks and answer `app.metadataCache.getBacklinksForFile()` from that index. When off, the built-in implementation answers instead and nothing is indexed.',
        name: 'Backlinks module',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({
              onChanged: () => {
                this.refresh();
              },
              propertyName: 'isBacklinksModuleEnabled',
              valueComponent: toggle
            });
          });
        }
      }),
      this.settingEx({
        desc: 'Whether to index `advanced-metadata-cache` code blocks, whose YAML describes the heading or block right above them the way properties (frontmatter) describe the note, so other plugins can read and search per-block properties. Reads only notes that contain code blocks. When off, nothing is indexed.',
        name: 'Block metadata module',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({
              onChanged: () => {
                this.refresh();
              },
              propertyName: 'isBlockMetadataModuleEnabled',
              valueComponent: toggle
            });
          });
        }
      }),
      this.settingEx({
        desc: 'The properties whose values the folded line of a block metadata panel shows, one per line, such as `created` and `updated`: the line then reads `created 2020-05-01 · updated 2026-12-01 · +3 more`. An exact name, or a pattern in which `*` stands for anything: `*Date` matches `dueDate` and `startDate`. Case-sensitive. Empty by default, which keeps the line naming the properties.',
        name: 'Values in the folded line',
        render: (setting) => {
          setting.addMultipleText((multipleText) => {
            this.bind({
              onChanged: () => {
                // A panel reads the setting when it renders, so the ones already on screen are rendered again.
                invokeAsyncSafely(async () => {
                  await rerenderPreviews({ app: this.app, language: BLOCK_METADATA_LANGUAGE });
                });
              },
              propertyName: 'blockMetadataSummaryPropertyNames',
              valueComponent: multipleText
            });
          });
        },
        visible: () => this.pluginSettingsComponent.settings.isBlockMetadataModuleEnabled
      }),
      this.settingEx({
        desc: 'Whether links and embeds written inside code blocks of the languages listed below count like any other link: in backlinks, outgoing links, the graph, and the updates a rename makes. Obsidian skips everything inside a code block, which is wrong for a block a plugin renders as a note, such as an `ad-note` admonition. Only notes with such a block are read. When off, those links are ignored as before.',
        name: 'Code block links module',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({
              onChanged: () => {
                this.refresh();
              },
              propertyName: 'isCodeBlockLinksModuleEnabled',
              valueComponent: toggle
            });
          });
        }
      }),
      this.settingEx({
        desc: 'The code block languages whose content is a note, one per line. An exact name, or a pattern in which `*` stands for anything: `ad-*` matches `ad-note` and `ad-warning`. Case-sensitive. Empty by default, so nothing changes until a language is listed here. Other plugins can add their own languages.',
        name: 'Code block languages',
        render: (setting) => {
          setting.addMultipleText((multipleText) => {
            this.bind({
              propertyName: 'codeBlockLinkLanguages',
              valueComponent: multipleText
            });
          });
        },
        visible: () => this.pluginSettingsComponent.settings.isCodeBlockLinksModuleEnabled
      }),
      this.settingEx({
        desc: 'Whether to index every external link: each `http` or `https` URL written in a note, bare, in a markdown link or in a property, outside code. Other plugins can then find which notes link to a page or a site, suggest URLs already used, and flag a host that looks like a typo of a common one. Obsidian keeps no record of external links, so every note is read once when this is switched on and when Obsidian starts. When off, nothing is indexed.',
        name: 'External links module',
        render: (setting) => {
          setting.addToggle((toggle) => {
            // No `onChanged` refresh: no other row depends on this module.
            this.bind({
              propertyName: 'isExternalLinksModuleEnabled',
              valueComponent: toggle
            });
          });
        }
      }),
      this.settingEx({
        desc: 'Whether to keep HTML source ranges for other plugins to check unknown tags and markup removed by Obsidian. Reads each note once, reuses a local checkpoint at startup, then follows edits. When off, HTML lookups are unavailable.',
        name: 'HTML module',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({ propertyName: 'isHtmlModuleEnabled', valueComponent: toggle });
          });
        }
      }),
      this.settingEx({
        desc: 'Whether to record when each heading of a note was created, last modified and last seen on screen, so other plugins can sort headings by those times. Obsidian keeps no such record. It is kept in a file in the plugin folder, never in the note unless Heading anchors in notes asks for it, and only for notes opened, created or changed while this is on. A change made on another device is stamped when it arrives here.',
        name: 'Headings module',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({
              onChanged: () => {
                this.refresh();
              },
              propertyName: 'isHeadingsModuleEnabled',
              valueComponent: toggle
            });
          });
        }
      }),
      this.settingEx({
        desc: 'Whether each heading shows when it was created, last modified and last seen, as a folded line next to it in Reading view and Live Preview: `created unknown · modified 2 hours ago · seen a few seconds ago`. Unfold it for the full dates. A time recorded before the note was tracked is unknown. Nothing is written into the note. Off by default.',
        name: 'Show heading times',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({
              propertyName: 'shouldShowHeadingTimes',
              valueComponent: toggle
            });
          });
        },
        visible: () => this.pluginSettingsComponent.settings.isHeadingsModuleEnabled
      }),
      this.settingEx({
        desc: 'The notes that keep their heading ids and created times in the note itself, one entry per line, so they survive a reinstall and travel with the note: each heading gets a block id on the line after it, such as `^charlie-delta`, which `[[note#^charlie-delta]]` links to, and its created time goes into the note\'s properties under `advanced-metadata-cache`. An entry is a folder or note path (a folder covers its subfolders), a glob such as `Journal/**/*.md`, or a regular expression such as `/^Topics\\//`, all matched ignoring letter case; `/` alone covers the whole vault. Write `\\*`, `\\?`, `\\[` and `\\\\` for those characters in a name. A note that already has that property is kept up to date wherever it is. Notes are written only when they are not being edited. Empty by default, so nothing is written into a note.',
        name: 'Heading anchors in notes',
        render: (setting) => {
          setting.addMultipleText((multipleText) => {
            this.bind({
              propertyName: 'headingAnchorFolders',
              valueComponent: multipleText
            });
          });
        },
        visible: () => this.pluginSettingsComponent.settings.isHeadingsModuleEnabled
      }),
      this.settingEx({
        desc: 'A date format that Set created time of the heading at the cursor accepts besides YYYY-MM-DD, YYYY-MM-DD HH:mm and YYYY-MM-DD HH:mm:ss, written in the moment.js syntax, such as `YYYY-MM-DD HH.mm.ss`. A time typed in it must match it exactly. The prompt is then filled in this format. Empty by default, which accepts the built-in forms only.',
        name: 'Created time format',
        render: (setting) => {
          setting.addMomentFormat((momentFormat) => {
            this.bind({
              propertyName: 'headingCreatedTimeFormat',
              valueComponent: momentFormat
            });
          });
        },
        visible: () => this.pluginSettingsComponent.settings.isHeadingsModuleEnabled
      }),
      this.settingEx({
        desc: 'Whether to index the display texts that links use for a file instead of its name, such as `alpha` in `[alpha](bravo.md)` or `[[bravo|alpha]]`, or `boarding pass` in `![[IMG_2231.jpg|boarding pass]]`, so other plugins can find a note or an attachment by them. It reads the links Obsidian has already parsed, never a note. When off, nothing is indexed.',
        name: 'Link texts module',
        render: (setting) => {
          setting.addToggle((toggle) => {
            // No `onChanged` refresh: no other row depends on this module.
            this.bind({
              propertyName: 'isLinkTextsModuleEnabled',
              valueComponent: toggle
            });
          });
        }
      }),
      this.settingEx({
        desc: 'Whether to index what every note is called - its name and its `aliases` - and answer `app.metadataCache.getLinkSuggestions()` from that index. That is what the `[[` autocomplete asks on every open, and the built-in implementation answers it by rescanning the whole vault each time. When off, the built-in implementation answers instead and nothing is indexed.',
        name: 'Names module',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({
              onChanged: () => {
                this.refresh();
              },
              propertyName: 'isNamesModuleEnabled',
              valueComponent: toggle
            });
          });
        }
      }),
      this.settingEx({
        desc: 'Whether other plugins may ask which notes carry a property (frontmatter), or a given value of it, without scanning the whole vault. Only the properties another plugin registers are indexed, so with none registered this costs nothing. The index is kept in a file in the plugin folder, so it answers at startup straight away. When off, those plugins scan the vault themselves.',
        name: 'Properties module',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({
              onChanged: () => {
                this.refresh();
              },
              propertyName: 'isPropertiesModuleEnabled',
              valueComponent: toggle
            });
          });
        }
      }),
      this.settingEx({
        desc: 'The properties (frontmatter) whose values are dates, one per line, so other plugins can find notes by date or by a recurring date. An exact name, or a pattern in which `*` stands for anything: `*Date` matches `birthDate` and `startDate`. Case-sensitive. A property whose type is Date or Date & time is a date property without being listed here.',
        name: 'Date properties',
        render: (setting) => {
          setting.addMultipleText((multipleText) => {
            this.bind({
              propertyName: 'datePropertyNames',
              valueComponent: multipleText
            });
          });
        },
        visible: () => this.pluginSettingsComponent.settings.isPropertiesModuleEnabled
      }),
      this.settingEx({
        desc: 'The IANA time zone used for dates without a zone in UTC queries, for example Europe/Kyiv. Leave empty to follow this device. A caller can override this for each query.',
        name: 'Default time zone',
        render: (setting) => {
          setting.addText((text) => {
            this.bind({ propertyName: 'defaultTimeZone', valueComponent: text });
          });
        },
        visible: () => this.pluginSettingsComponent.settings.isPropertiesModuleEnabled
      }),
      this.settingEx({
        desc: 'Whether to index which notes carry each tag, written in the body or in the `tags` property, so other plugins can find the notes tagged `#project` without scanning the whole vault. It reads the tags Obsidian has already parsed, never a note. When off, nothing is indexed.',
        name: 'Tags module',
        render: (setting) => {
          setting.addToggle((toggle) => {
            // No `onChanged` refresh: no other row depends on this module.
            this.bind({
              propertyName: 'isTagsModuleEnabled',
              valueComponent: toggle
            });
          });
        }
      }),
      this.settingEx({
        desc: 'Whether to treat a property (frontmatter) as a name for the note carrying it, alongside its own name and its `aliases`. Nothing is indexed up front: the properties are read per note, on demand, and they join what the `Names` module answers about. Other plugins can read the same list and the same per-note answer, so the property is named here once rather than in each of them.',
        name: 'Titles module',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({
              onChanged: () => {
                this.refresh();
              },
              propertyName: 'isTitlesModuleEnabled',
              valueComponent: toggle
            });
          });
        }
      }),
      this.settingEx({
        desc: 'The properties (frontmatter) whose values name the note, one per line. Order matters only for the order the titles come back in.',
        name: 'Title properties',
        render: (setting) => {
          setting.addMultipleText((multipleText) => {
            this.bind({
              propertyName: 'titlePropertyNames',
              valueComponent: multipleText
            });
          });
        },
        visible: () => this.pluginSettingsComponent.settings.isTitlesModuleEnabled
      }),
      this.settingEx({
        desc: 'The property (a frontmatter key) under which a note lists its own properties whose values name it: with `aliasProperties: [documentId, obj.key]`, a note carrying `documentId: 12345` and `obj: {key: alpha}` is also named `12345` and `alpha`, so a value is written once, as a property, and not copied into `aliases`. A dot steps into a nested property. Leave it empty to stop notes listing their own.',
        name: 'Note alias properties key',
        render: (setting) => {
          setting.addText((text) => {
            this.bind({
              propertyName: 'aliasPropertiesPropertyName',
              valueComponent: text
            });
          });
        },
        visible: () => this.pluginSettingsComponent.settings.isTitlesModuleEnabled
      }),
      this.settingEx({
        desc: 'Names built from name parts, one pattern per line, its properties separated by commas: `lastName, firstName` names a note with `lastName: Smith` and `firstName: John` as `Smith John`. A missing part is skipped. `file.basename` stands for the file name of the note, without its extension, so `distro, file.basename` also names `Firewall setup` with `distro: Ubuntu` as `Ubuntu Firewall setup`. A part may hold several forms, as a list, or keyed by the form with its languages as the value - `{Наумов: [ru, uk], Naumov: [en]}` - and then each pattern is built once per language, never mixing two.',
        name: 'Name patterns',
        render: (setting) => {
          setting.addMultipleText((multipleText) => {
            this.bind({
              componentToPluginSettingsValueConverter: (lines: readonly string[]) => parseCommaSeparatedLines(lines),
              pluginSettingsToComponentValueConverter: (namePatterns: readonly (readonly string[])[]): readonly string[] => namePatterns.map((namePattern) => namePattern.join(', ')),
              propertyName: 'titleNamePatterns',
              valueComponent: multipleText
            });
          });
        },
        visible: () => this.pluginSettingsComponent.settings.isTitlesModuleEnabled
      }),
      this.settingEx({
        desc: 'Words that mean one name, one group per line, its forms separated by commas: with `Alexander, Alex, Sasha`, a search for `Sasha Smith` finds the note with `firstName: Alexander` and `lastName: Smith`. It works on the properties of the name patterns above, so set those first. A form may stand in several groups: with `Alexandra, Sasha` too, the search finds both people. These names only help you search, in the Quick switcher and, if titles are offered there, in the `[[` autocomplete. A note is listed under one of them only when nothing written in it matches as well.',
        name: 'Common aliases',
        render: (setting) => {
          setting.addMultipleText((multipleText) => {
            this.bind({
              componentToPluginSettingsValueConverter: (lines: readonly string[]) => parseCommaSeparatedLines(lines),
              pluginSettingsToComponentValueConverter: (groups: readonly (readonly string[])[]): readonly string[] => groups.map((group) => group.join(', ')),
              propertyName: 'commonAliases',
              valueComponent: multipleText
            });
          });
        },
        visible: () => this.pluginSettingsComponent.settings.isTitlesModuleEnabled
      }),
      this.settingEx({
        desc: 'Whether the `[[` autocomplete offers a note under its titles as well as under its own name and its `aliases`. Off by default, because with it off the list this plugin answers with is the one Obsidian would have built, only faster. With it on, the title entries are appended to that list, and accepting one writes a link like `[[Notes/some-note|The Real Name]]` - which keeps working even if this plugin is switched off later. A title already matching the note name or one of the `aliases` is not offered twice.',
        name: 'Offer titles in the [[ autocomplete',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({
              propertyName: 'shouldOfferTitlesInLinkSuggestions',
              valueComponent: toggle
            });
          });
        },
        // Both modules, because it does nothing without either: the `Names` module owns the list, and
        // the `Titles` module is what makes a title a name at all. An inert toggle would be worse than
        // an absent one.
        visible: () => this.pluginSettingsComponent.settings.isNamesModuleEnabled && this.pluginSettingsComponent.settings.isTitlesModuleEnabled
      }),
      this.settingEx({
        desc: 'Whether to index which notes mention which note names, so the Backlinks pane\'s `Unlinked mentions` section reads only the notes that mention the open note instead of every note in the vault. It finds exactly what the built-in section finds. Every note is read once when it starts, in the background; until then the built-in section answers. When off, nothing is indexed.',
        name: 'Unlinked mentions module',
        render: (setting) => {
          setting.addToggle((toggle) => {
            // No `onChanged` refresh: no other row depends on this module.
            this.bind({
              propertyName: 'isUnlinkedMentionsModuleEnabled',
              valueComponent: toggle
            });
          });
        }
      }),
      this.settingEx({
        desc: 'Whether to refresh the backlink panels automatically when a note is saved.',
        name: 'Should automatically refresh backlink panels',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({
              propertyName: 'shouldAutomaticallyRefreshBacklinkPanels',
              valueComponent: toggle
            });
          });
        },
        visible: () => this.pluginSettingsComponent.settings.isBacklinksModuleEnabled
      }),
      this.settingEx({
        desc: 'Whether to show progress bar on load.',
        name: 'Should show progress bar on load',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({
              propertyName: 'shouldShowProgressBarOnLoad',
              valueComponent: toggle
            });
          });
        },
        visible: () => this.pluginSettingsComponent.settings.isBacklinksModuleEnabled
      }),
      this.settingEx({
        desc: 'Whether configured file types and parsers registered by other plugins supply properties, headings, tags and links to Obsidian. Nothing is read until an extension or parser is added. Canvas links already use Obsidian’s own index.',
        name: 'Non-Markdown module',
        render: (setting) => {
          setting.addToggle((toggle) => {
            this.bind({
              onChanged: () => {
                this.refresh();
              },
              propertyName: 'isNonMarkdownModuleEnabled',
              valueComponent: toggle
            });
          });
        }
      }),
      this.settingEx({
        desc: 'File extensions whose content uses Markdown syntax, one per line, for example mdx, fountain or txt. Exact, case-insensitive; a leading dot is optional. This indexes Markdown syntax only and does not change how files open. Native md, canvas and base files keep their own parsers.',
        name: 'Markdown file extensions',
        render: (setting) => {
          setting.addMultipleText((multipleText) => {
            this.bind({ propertyName: 'markdownFileExtensions', valueComponent: multipleText });
          });
        },
        visible: () => this.pluginSettingsComponent.settings.isNonMarkdownModuleEnabled
      }),
      this.settingEx({
        desc: 'Whether this device syncs the state this plugin shares between devices: heading times, and the names of the properties other plugins asked it to index. When on, it is written to the plugin data folder below, for your sync tool to carry. When off, it stays in this device’s local storage and no folder is created. Each device decides for itself, and turning it off deletes nothing.',
        name: 'Sync between devices',
        render: (setting) => {
          setting.addToggle((toggle) => {
            toggle.setValue(this.pluginDataSync.isSyncEnabled);
            toggle.onChange(convertAsyncToSync(async (isEnabled: boolean) => {
              try {
                await this.pluginDataSync.setSyncEnabled(isEnabled);
              } catch (error) {
                this.showError('Sync between devices', error);
              }
              this.refresh();
            }));
          });
        }
      }),
      this.settingEx({
        desc: 'The folder the synced state goes to, in its own `advanced-metadata-cache` subfolder. Shared with other plugins that keep their sync data the same way. Changing it moves nothing: press Move, on one device, while sync is on. The history is copied and verified, the old folder is kept for the devices that have not caught up yet, and the folder is added to Excluded files. A hidden folder is refused, because sync tools skip it.',
        name: 'Plugin data folder',
        render: (setting) => {
          setting.addText((text) => {
            this.bind({ propertyName: 'pluginDataFolder', valueComponent: text });
          });
          setting.addButton((button) => {
            button.setButtonText('Move');
            button.setDisabled(!this.pluginDataSync.isSyncEnabled);
            button.onClick(convertAsyncToSync(async () => {
              try {
                await this.pluginDataSync.relocate(this.pluginSettingsComponent.settings.pluginDataFolder);
              } catch (error) {
                this.showError('Plugin data folder', error);
              }
              this.refresh();
            }));
          });
        }
      })
    ];
  }

  private showError(title: string, error: unknown): void {
    this.pluginNoticeComponent.showNotice(`${title}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
