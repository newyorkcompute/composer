import type { ForgeConfig } from "@electron-forge/shared-types";
import { MakerDMG } from "@electron-forge/maker-dmg";
import { MakerZIP } from "@electron-forge/maker-zip";
import { FusesPlugin } from "@electron-forge/plugin-fuses";
import { VitePlugin } from "@electron-forge/plugin-vite";
import { FuseV1Options, FuseVersion } from "@electron/fuses";

import { buildEngine, enginePath } from "@composer/engine/build";
import { appMetadata } from "./src/app-metadata";

// The other platforms have no audio output for it yet.
const hasNativeEngine = process.platform === "darwin";

/** Set only for a release. See docs/releasing.md. */
const { COMPOSER_SERVER_URL, COMPOSER_SIGNING_IDENTITY, COMPOSER_SIGNING_KEYCHAIN } = process.env;

const config: ForgeConfig = {
  packagerConfig: {
    asar: true,
    name: appMetadata.productName,
    // Also the program's file name, which macOS shows as the name of the running app.
    executableName: appMetadata.productName,
    appBundleId: appMetadata.appBundleId,
    appCategoryType: appMetadata.appCategoryType,
    appCopyright: appMetadata.copyright,
    icon: `assets/${appMetadata.iconName}.icns`,
    osxSign: COMPOSER_SIGNING_IDENTITY
      ? {
          identity: COMPOSER_SIGNING_IDENTITY,
          keychain: COMPOSER_SIGNING_KEYCHAIN,
          // The certificate is our own, so macOS doesn't list it as valid.
          identityValidation: false,
          continueOnError: false,
          // The hardened runtime is for notarized apps. Without an Apple team it would keep
          // Composer from loading its own frameworks.
          optionsForFile: () => ({ hardenedRuntime: false, timestamp: "none" }),
        }
      : undefined,
    // The website opens these links to finish a sign-in. See src/shared/composer-account.ts.
    // A build without a server has no sign-in, so it must not take them from the real app.
    protocols: COMPOSER_SERVER_URL ? [{ name: appMetadata.productName, schemes: ["composer"] }] : [],
    extraResource: [...(hasNativeEngine ? [enginePath] : []), "../../THIRD_PARTY_NOTICES.md"],
    extendInfo: {
      NSAppTransportSecurity: {
        NSAllowsArbitraryLoads: false,
      },
      NSMicrophoneUsageDescription:
        "Composer will request microphone access only when you record audio, hear yourself or dictate a message.",
    },
  },
  rebuildConfig: {},
  hooks: {
    generateAssets: async (_config, _platform, arch) => {
      if (hasNativeEngine) await buildEngine({ arch });
    },
  },
  makers: [
    new MakerDMG({ icon: `assets/${appMetadata.iconName}.icns` }),
    new MakerZIP(
      COMPOSER_SIGNING_IDENTITY
        ? {
            // Adds RELEASES.json, where src/main/app-updates.ts looks for newer versions.
            macUpdateManifestBaseUrl: "https://github.com/newyorkcompute/composer/releases/latest/download",
          }
        : {},
      ["darwin"],
    ),
  ],
  plugins: [
    new VitePlugin({
      build: [
        {
          entry: "src/main.ts",
          config: "vite.main.config.ts",
          target: "main",
        },
        {
          entry: "src/preload.ts",
          config: "vite.preload.config.ts",
          target: "preload",
        },
      ],
      renderer: [
        {
          name: "main_window",
          config: "vite.renderer.config.ts",
        },
      ],
    }),
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      // Would make macOS ask for the login password after every update, as mac-key-storage.ts
      // explains. Composer's window opens no websites, so it has no cookies worth encrypting.
      [FuseV1Options.EnableCookieEncryption]: false,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};

export default config;
