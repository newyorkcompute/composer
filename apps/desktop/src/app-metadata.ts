/** Set by `npm run package:mac`. vite.main.config.ts keeps its value in a packaged app. */
const isRelease = process.env.COMPOSER_RELEASE === "1";

export const appMetadata = {
  /**
   * Also names the folder for settings and the keychain entry. So a build that isn't a release has
   * its own, and can't damage those of the real app. Never change a release's name.
   */
  productName: isRelease ? "Composer" : "Composer Dev",
  /** The icon's file name in assets, without its ending. */
  iconName: isRelease ? "Composer" : "ComposerDev",
  /**
   * Off in releases until OpenAI confirms that its rules for people's own ChatGPT plans cover
   * Composer. When this goes on, add ChatGPT to the website's privacy page and to README.md, and
   * take the note that it is only in Composer Dev out of docs/ai-services.md.
   */
  offersChatGptPlan: !isRelease,
  appBundleId: "com.newyorkcompute.composer",
  appCategoryType: "public.app-category.music",
  copyright: "Copyright © 2026 New York Compute",
  /** Shown in the About window. These licences require the credit. */
  credits:
    "Piano recordings adapted from the Salamander Grand Piano V3 by Alexander Holm, CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/).\n\nNotes are found in audio with SwiftF0, copyright © 2025-2026 Lars Nieradzik, MIT License (https://github.com/lars76/swift-f0).\n\nChords are found with weights learned from GuitarSet by Qingyang Xi and others (https://doi.org/10.5281/zenodo.3371780) and the Artificial Audio Multitracks Dataset by Fabian Ostermann and Igor Vatolkin (https://doi.org/10.5281/zenodo.6771120), CC BY 4.0, and the Schubert Winterreise Dataset by Christof Weiß and others (https://doi.org/10.5281/zenodo.10839767), CC BY 3.0.\n\nThe knobs on devices are adapted from audio/ui, copyright © 2025 Ouest Labs, MIT License (https://github.com/ouestlabs/audio-ui).\n\nThe compressor and the waves of the synths follow the ones in Chromium, copyright © 2011-2012 Google Inc., BSD License (https://source.chromium.org/chromium/chromium/src/+/main:LICENSE).\n\nSongs are saved as MP3 with LAME (https://lame.sourceforge.io) and as M4A with FFmpeg (https://ffmpeg.org), both LGPL, and as FLAC with libFLAC, copyright © Josh Coalson and the Xiph.Org Foundation, BSD License (https://xiph.org/flac), through Mediabunny, MPL 2.0 (https://mediabunny.dev).",
} as const;
