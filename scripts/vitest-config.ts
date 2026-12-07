import type { ObsidianPluginVitestConfigContext } from '@mnaoumov/obsidian-dev-toolkit/test-runners/vitest-config';
import type { TestProjectConfiguration } from 'vitest/config';

import { defineObsidianPluginVitestConfig } from '@mnaoumov/obsidian-dev-toolkit/test-runners/vitest-config';

import { CAPTURE_HOOK_TIMEOUT_IN_MILLISECONDS } from './helpers/capture-budget.ts';
import { SCREENSHOT_AVD_NAME } from './helpers/screenshot-avd.ts';

/**
 * The screenshot-capture suites that write
 * `images/screenshots/screenshot-*.png`.
 *
 * They are named `*.desktop-capture.` / `*.android-capture.` rather than
 * `*.desktop.` / `*.android.` so they match NONE of the standard project globs.
 * That keeps them out of `npm run test:integration` entirely — capturing is an
 * explicit operation (`npm run capture:screenshots`), not something every test
 * run does. Folding them into the standard projects would rewrite ten PNGs on
 * every run and dirty the tree mid-release.
 */
const DESKTOP_CAPTURE_TEST_FILES = 'src/screenshots.desktop-capture.integration.test.ts';
const ANDROID_CAPTURE_TEST_FILES = 'src/**/*.android-capture.integration.test.ts';

/**
 * The README's demo films, which write PNG frames into `demo-films/` for `encode-demo-films`
 * (`npm run capture:films`).
 *
 * They share the `*.desktop-capture.` suffix with the desktop store shots, so each of the two desktop
 * capture projects names its files: refreshing the screenshots must not re-record the film, and the other
 * way round.
 */
const FILMS_CAPTURE_DESKTOP_TEST_FILES = 'src/captures/*.desktop-capture.integration.test.ts';
const APPIUM_URL = 'http://localhost:4723';

/**
 * This AVD is cold-booted and rarely used, so Obsidian's first layout on it is
 * far slower than on the well-warmed shared one; the 90s default expires while
 * it is still starting up.
 */
const LAYOUT_READY_TIMEOUT_IN_MILLISECONDS = 240_000;

/**
 * The demo-vault button suite. It drives a real desktop Obsidian like the desktop project, but opens
 * a copy of the in-repo `demo-vault/` rather than an empty vault — hence its own `globalSetup` — and
 * needs its own suffix so the desktop project does not also collect it and open it against a vault
 * with no notes in it.
 */
const DEMO_VAULT_TEST_FILES = 'src/**/*.demo-vault.integration.test.ts';

/**
 * One `it` per note runs every button in that note, and each button re-opens the note, walks the
 * preview to find itself and then waits up to 15s for a result. A note with a dozen buttons therefore
 * blows well past the desktop project's 30s default — which fails the whole note with a bare vitest
 * timeout instead of naming the button that actually misbehaved.
 */
const DEMO_VAULT_TIMEOUT_IN_MILLISECONDS = 600_000;

/**
 * The suites measured against a copy of a real vault's notes (`AMC_REAL_VAULT_PATH`). Their own suffix keeps them out
 * of every standard project: the copy is a private vault, so the run is an explicit
 * `npm run test:integration:real-vault` (desktop) or `npm run test:integration:real-vault:android`, never part of a
 * gate. Both projects run the same suites, so the two platforms' numbers measure the same steps.
 */
const REAL_VAULT_TEST_FILES = 'src/**/*.real-vault.integration.test.ts';

/**
 * The emulator's guest CPUs for the Android real-vault run. The harness also caps it by `BULK_CORES`; stating it keeps
 * the measurement's conditions the same whatever the machine's budget, and the published numbers name it.
 */
const REAL_VAULT_ANDROID_CPU_COUNT = 2;

/**
 * Opening a vault of tens of thousands of notes on the emulator outlasts the 90 s and 180 s startup defaults.
 */
const REAL_VAULT_ANDROID_STARTUP_TIMEOUT_IN_MILLISECONDS = 1_800_000;

/**
 * Copying and then parsing tens of thousands of real notes outlasts every standard hook budget.
 */
const REAL_VAULT_TIMEOUT_IN_MILLISECONDS = 3_600_000;

/**
 * Obsidian's own startup parse of such a vault holds the renderer for well over the 30 s default per command, so even
 * the first short poll waits that long for its turn.
 */
const REAL_VAULT_COMMAND_TIMEOUT_IN_MILLISECONDS = 600_000;

export const config = defineObsidianPluginVitestConfig({
  customProjects(context: ObsidianPluginVitestConfigContext): TestProjectConfiguration[] {
    return [
      {
        test: {
          ...context.desktop,
          hookTimeout: CAPTURE_HOOK_TIMEOUT_IN_MILLISECONDS,
          include: [DESKTOP_CAPTURE_TEST_FILES],
          name: 'capture-screenshots:desktop',
          testTimeout: CAPTURE_HOOK_TIMEOUT_IN_MILLISECONDS
        }
      },
      {
        test: {
          ...context.desktop,
          hookTimeout: CAPTURE_HOOK_TIMEOUT_IN_MILLISECONDS,
          include: [FILMS_CAPTURE_DESKTOP_TEST_FILES],
          name: 'capture-films:desktop',
          testTimeout: CAPTURE_HOOK_TIMEOUT_IN_MILLISECONDS
        }
      },
      {
        test: {
          ...context.android,
          environmentOptions: {
            obsidianTransport: {
              appiumUrl: APPIUM_URL,
              avdName: SCREENSHOT_AVD_NAME,
              layoutReadyTimeoutInMilliseconds: LAYOUT_READY_TIMEOUT_IN_MILLISECONDS,
              type: 'obsidian-android-appium'
            }
          },
          hookTimeout: CAPTURE_HOOK_TIMEOUT_IN_MILLISECONDS,
          include: [ANDROID_CAPTURE_TEST_FILES],
          name: 'capture-screenshots:android',
          testTimeout: CAPTURE_HOOK_TIMEOUT_IN_MILLISECONDS
        }
      },
      {
        test: {
          ...context.desktop,
          globalSetup: ['./scripts/demo-vault-global-setup.ts'],
          include: [DEMO_VAULT_TEST_FILES],
          name: 'integration-tests:demo-vault',
          testTimeout: DEMO_VAULT_TIMEOUT_IN_MILLISECONDS
        }
      },
      {
        test: {
          ...context.desktop,
          environmentOptions: {
            obsidianTransport: {
              commandTimeoutInMilliseconds: REAL_VAULT_COMMAND_TIMEOUT_IN_MILLISECONDS,
              // Startup timing requires a visible window so Chromium does not throttle link resolution.
              isObsidianAppVisible: true,
              type: 'obsidian-cdp'
            }
          },
          globalSetup: ['./scripts/real-vault-global-setup.ts'],
          hookTimeout: REAL_VAULT_TIMEOUT_IN_MILLISECONDS,
          include: [REAL_VAULT_TEST_FILES],
          name: 'integration-tests:real-vault',
          testTimeout: REAL_VAULT_TIMEOUT_IN_MILLISECONDS
        }
      },
      {
        test: {
          ...context.android,
          environmentOptions: {
            obsidianTransport: {
              appiumUrl: APPIUM_URL,
              appStartTimeoutInMilliseconds: REAL_VAULT_ANDROID_STARTUP_TIMEOUT_IN_MILLISECONDS,
              avdName: 'obsidian_test',
              emulatorCpuCount: REAL_VAULT_ANDROID_CPU_COUNT,
              layoutReadyTimeoutInMilliseconds: REAL_VAULT_ANDROID_STARTUP_TIMEOUT_IN_MILLISECONDS,
              type: 'obsidian-android-appium'
            }
          },
          globalSetup: ['./scripts/real-vault-global-setup.ts'],
          hookTimeout: REAL_VAULT_TIMEOUT_IN_MILLISECONDS,
          include: [REAL_VAULT_TEST_FILES],
          name: 'integration-tests:android-real-vault',
          testTimeout: REAL_VAULT_TIMEOUT_IN_MILLISECONDS
        }
      }
    ];
  },
  editContext(context: ObsidianPluginVitestConfigContext): void {
    /*
     * The performance vault is pre-populated with a large note tree before open, which the shared
     * global setup knows nothing about. Without this the project opens an EMPTY vault and every suite
     * fails with a domain-shaped assertion ("Target note not found", "expected +0 to be 1000") that
     * reads as a plugin regression rather than as missing wiring.
     */
    context.desktopPerformance.globalSetup = ['./scripts/vitest-global-setup-performance.ts'];
  }
});
