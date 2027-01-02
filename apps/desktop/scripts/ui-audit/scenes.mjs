import desktopPackage from "../../package.json" with { type: "json" };
import { dropFile, find, pointAt, press } from "../composer-app/controls.mjs";
import { TEST_RECIPES } from "@composer/song/recipe-fixtures";
import { LOOP_FILE, SONG_FILE, TAKES_PROJECT_FILE } from "./fixtures.mjs";
import { PLUGIN_HOME, PLUGIN_NAME } from "./plugin-home.mjs";

const TRACK_COLOR_COUNT = 7;
const TRACK_HEADER = ".editor-track-header[data-track-id]";

const KEYS_CLIP = '[aria-label^="Keys on Keys"]';
const LOOP_CLIP = '[aria-label^="Loop on Loop"]';

const escape = (page) => page.keyboard.press("Escape");

const userMessage = (text) => ({ id: "ask", role: "user", parts: [{ type: "text", text }] });

/** The audit's requests are never answered, so what a reply leads to comes from a saved chat. */
async function reopenWithChat(page, chat) {
  await page.evaluate(
    (saved) =>
      window.composer.chat.save(
        {
          version: 1,
          chatId: "proj-new",
          updatedAt: new Date().toISOString(),
          ...saved,
        },
        // The project that the app started with.
        1,
      ),
    chat,
  );
  await page.reload();
  await press(page, "button", "AI Chat");
}

/**
 * What the audit looks at, in order. Each scene builds on the one before it.
 * `open` brings the surface up, `shows` must be on screen for the scene to count,
 * and `close` puts the window back when the surface would cover the next scene.
 * A scene with `ownAppEnv` has an app to itself, started with those environment variables.
 * With `needsPlugin` too, `PLUGIN_HOME` has a plugin that the app can play.
 * With `hasTakesSong` too, `TAKES_PROJECT_FILE` is the song that was open before.
 * With `isFirstLaunch` too, that app starts with the welcome screen, and with `isAfterUpdate` as it
 * does right after an update.
 */
async function startHum(page) {
  await press(page, "button", "Add to message");
  await press(page, "menuitem", "Hum or sing");
}

export const SCENES = [
  {
    id: "empty-project",
    open: async () => {},
    shows: find("button", "Add track or import"),
  },
  {
    id: "splice-sign-in",
    open: (page) => press(page, "tab", "Splice"),
    shows: find("button", "Connect Splice"),
    close: (page) => press(page, "tab", "My samples"),
  },
  {
    id: "generated-audio",
    open: async (page) => {
      await press(page, "button", "Filter samples");
      await press(page, "menuitemradio", "Generated");
      await pointAt(page, "::-p-text(Warm pads)");
    },
    shows: "::-p-text(Warm pads)",
    close: (page) => press(page, "button", "Generated, remove filter"),
  },
  {
    id: "sample-filter",
    open: (page) => press(page, "button", "Filter samples"),
    shows: find("menuitemradio", "One-shots"),
    close: escape,
  },
  {
    id: "no-matching-samples",
    open: (page) => page.type(find("textbox", "Search samples"), "kazoo"),
    shows: find("button", "Show all samples"),
    close: (page) => press(page, "button", "Show all samples"),
  },
  {
    id: "sample-folder",
    open: async (page) => {
      await press(page, "treeitem", "Drums 1");
      await pointAt(page, "::-p-text(Kick Loop)");
    },
    shows: "::-p-text(Kick Loop)",
  },
  {
    id: "sample-preview",
    open: (page) => page.click("::-p-text(Kick Loop)"),
    shows: find("slider", "Preview position"),
  },
  {
    id: "add-track-menu",
    open: (page) => press(page, "button", "Add track or import"),
    shows: find("menuitem", "New MIDI track"),
    close: escape,
  },
  {
    id: "song",
    open: async (page) => {
      await dropFile(page, SONG_FILE);
      await page.waitForSelector(find("group", "Keys track"));
      await dropFile(page, LOOP_FILE);
    },
    shows: find("group", "Loop track"),
  },
  {
    id: "project-settings",
    open: (page) => press(page, "button", "Tempo 120 BPM. Open project settings"),
    shows: find("spinbutton", "Tempo in BPM"),
    close: escape,
  },
  {
    id: "export-menu",
    open: (page) => press(page, "button", "Export"),
    shows: "::-p-text(Song as WAV)",
    close: escape,
  },
  {
    id: "profile-menu",
    open: (page) => press(page, "button", "Profile menu: Settings"),
    shows: find("menuitem", "Send feedback"),
    close: escape,
  },
  {
    id: "feedback",
    open: async (page) => {
      await press(page, "button", "Send feedback");
      await page.waitForSelector(find("dialog", "Send feedback"));
      await press(page, "radio", "An idea");
      await press(page, "button", "Send");
    },
    shows: "::-p-text(Write your feedback first.)",
    close: escape,
  },
  {
    id: "snap-menu",
    open: (page) => press(page, "button", "Snap 1/16"),
    shows: "::-p-text(Snap to bar lines)",
    close: escape,
  },
  {
    id: "section-menu",
    open: async (page) => {
      await press(page, "button", "Add section at playhead marker. Right-click the section lane to add at a specific bar.");
      await page.waitForSelector(find("textbox", "Section name"));
      await page.keyboard.press("Enter");
      await pointAt(page, find("button", "SECTION 1"), { button: "right" });
    },
    shows: find("menuitem", "Delete with music"),
    close: escape,
  },
  {
    id: "bar-menu",
    open: (page) => pointAt(page, ".editor-ruler", { button: "right", offset: { x: 250, y: 40 } }),
    shows: "::-p-text(Insert empty bars at bar)",
    close: escape,
  },
  {
    id: "track-menu",
    open: (page) => pointAt(page, find("button", "Select Keys"), { button: "right" }),
    shows: find("menuitem", "Rename track"),
    close: escape,
  },
  {
    id: "automation-menu",
    open: (page) => press(page, "button", "Keys automation"),
    shows: find("button", "Pan"),
  },
  {
    id: "automation-lane",
    open: (page) => press(page, "button", "Volume"),
    shows: ".editor-automation-lane",
    close: async (page) => {
      await press(page, "button", "Hide lane");
      await escape(page);
    },
  },
  {
    id: "clip-menu",
    open: (page) => pointAt(page, LOOP_CLIP, { button: "right" }),
    shows: "::-p-text(Split at playhead)",
    close: escape,
  },
  {
    id: "audio-editor",
    open: async (page) => {
      await pointAt(page, LOOP_CLIP);
      await press(page, "button", "More in the audio editor");
    },
    shows: "::-p-text(Slice every)",
  },
  {
    id: "clip-timing",
    open: async (page) => {
      await pointAt(page, '[role="option"][aria-label^="Hit at"]');
      const hits = await page.waitForSelector(find("listbox", "Hits"));
      await hits.press("ArrowRight");
    },
    shows: "::-p-text(Reset hit)",
  },
  {
    id: "piano-roll",
    open: async (page) => {
      await pointAt(page, KEYS_CLIP, { count: 2 });
      // Brings a C into view, the only white key with its name on it.
      const grid = await page.waitForSelector(".editor-piano-roll-grid-scroll");
      await grid.evaluate((element) => element.scrollBy(0, 40));
    },
    shows: '[aria-label^="Note "]',
  },
  {
    id: "quantize-feel",
    open: async (page) => {
      await pointAt(page, '[aria-label^="Note "]');
      await press(page, "button", "Quantize strength and swing");
    },
    shows: "::-p-text(Quantize feel)",
    close: escape,
  },
  {
    id: "strum",
    open: (page) => press(page, "button", "Strum 1 selected note"),
    shows: find("slider", "Strum amount"),
    close: escape,
  },
  {
    id: "arpeggiate",
    open: async (page) => {
      await press(page, "button", "Arpeggiate 1 selected note");
      // The window is zoomed out so far that shorter notes are too small to click.
      await press(page, "combobox", "Arpeggio speed");
      await press(page, "option", "1/8");
    },
    shows: find("combobox", "Arpeggio direction"),
    close: escape,
  },
  {
    id: "add-device-menu",
    open: async (page) => {
      await press(page, "button", "Keys FX 0 on");
      await press(page, "button", "Add device");
    },
    shows: find("menuitem", "Compressor"),
  },
  {
    id: "devices",
    open: async (page) => {
      for (const device of ["EQ", "Compressor", "Reverb", "Delay", "Filter"]) {
        const isMenuOpen = await page.$(find("menuitem", device));
        if (!isMenuOpen) await press(page, "button", "Add device");
        await press(page, "menuitem", device);
        await page.waitForSelector(find("button", `Remove ${device}`));
      }
    },
    shows: find("button", "Remove Filter"),
  },
  {
    id: "own-effect-devices",
    open: async (page) => {
      for (const device of [
        "Limiter",
        "Gate",
        "Distortion",
        "Saturator",
        "Bitcrusher",
        "Chorus",
        "Flanger",
        "Phaser",
        "Tremolo",
        "De-esser",
        "Utility",
      ]) {
        await press(page, "button", "Add device");
        await press(page, "menuitem", device);
        await page.waitForSelector(find("button", `Remove ${device}`));
      }
    },
    shows: find("button", "Remove Utility"),
  },
  {
    id: "device-automation",
    open: async (page) => {
      await press(page, "button", "Automate Filter: High cut");
      await pointAt(page, ".editor-automation-lane", { count: 2 });
      await press(page, "button", "Keys A 1, Filter: High cut automation");
    },
    shows: find("button", "High cut 1 point"),
    close: async (page) => {
      await press(page, "button", "Hide lane");
      await escape(page);
      await press(page, "button", "Collapse devices");
    },
  },
  {
    id: "master-devices",
    open: async (page) => {
      await press(page, "button", "Master FX 0 on");
      await press(page, "button", "Add device");
      await press(page, "menuitem", "Compressor");
    },
    shows: find("region", "Final limiter"),
    close: (page) => press(page, "button", "Collapse devices"),
  },
  {
    id: "described-effect",
    open: async (page) => {
      // As another window leaves it there.
      await page.evaluate((plugins) => {
        localStorage.setItem("composer.myPlugins", JSON.stringify(plugins));
        window.dispatchEvent(new StorageEvent("storage", { key: "composer.myPlugins" }));
      }, [TEST_RECIPES.tape]);
      await press(page, "button", "Master FX 1 on");
      await press(page, "button", "Add device");
      await press(page, "menuitem", "My plugins");
      await press(page, "menuitem", "Dusty Tape");
      await press(page, "button", "Inside");
    },
    shows: find("dialog", "Inside Dusty Tape"),
    close: async (page) => {
      await escape(page);
      await press(page, "button", "Collapse devices");
    },
  },
  {
    id: "master-automation-menu",
    open: (page) => press(page, "button", "Master automation"),
    shows: find("button", "Fade out the song"),
  },
  {
    id: "master-fade-out",
    open: (page) => press(page, "button", "Fade out the song"),
    shows: find("group", "Master Volume automation lane"),
    close: async (page) => {
      await press(page, "button", "Master A 2, Volume automation");
      await press(page, "button", "Hide lane");
      await escape(page);
    },
  },
  {
    id: "group-tracks",
    open: async (page) => {
      await press(page, "button", "Add track or import");
      await press(page, "menuitem", "Group tracks…");
      const checkbox = await page.waitForSelector("[role=dialog] [role=checkbox]");
      await checkbox.click();
    },
    shows: find("button", "Create group"),
    close: (page) => press(page, "button", "Create group"),
  },
  {
    id: "group-devices",
    open: (page) => page.waitForSelector(find("button", "Ungroup")),
    shows: find("group", "Group 1 group"),
    close: (page) => press(page, "button", "Collapse devices"),
  },
  {
    id: "group-automation",
    open: async (page) => {
      await press(page, "button", "Group 1 automation");
      await press(page, "button", "Volume");
    },
    shows: find("group", "Group 1 Volume automation lane"),
    close: async (page) => {
      await press(page, "button", "Hide lane");
      await escape(page);
    },
  },
  {
    id: "folded-group",
    open: (page) => press(page, "button", "Group 1 tracks"),
    shows: '[aria-label="Group 1 tracks"][aria-expanded="false"]',
    close: (page) => press(page, "button", "Group 1 tracks"),
  },
  {
    id: "shared-effect",
    open: async (page) => {
      await press(page, "button", "Add track or import");
      await press(page, "menuitem", "Shared reverb");
      const send = await page.waitForSelector(find("slider", "Keys"));
      await send.press("End");
    },
    shows: find("group", "Shared reverb effect"),
    close: (page) => press(page, "button", "Collapse devices"),
  },
  {
    id: "mixer",
    open: (page) => press(page, "button", "Mixer"),
    shows: find("group", "Master channel"),
    close: (page) => press(page, "button", "Collapse mixer"),
  },
  {
    id: "drum-pads",
    open: async (page) => {
      await pointAt(page, LOOP_CLIP, { button: "right" });
      await pointAt(page, find("menuitem", "Play on drum pads"));
      await press(page, "button", "Loop pads FX 0 on");
    },
    shows: find("button", "Load a sample on High tom"),
    close: (page) => press(page, "button", "Undo"),
  },
  {
    id: "step-sequencer",
    open: async (page) => {
      await pointAt(page, LOOP_CLIP, { button: "right" });
      await pointAt(page, find("menuitem", "Play on drum pads"));
      await press(page, "radio", "Clip");
      await press(page, "button", "Start from a beat");
      await press(page, "menuitem", "Boom bap");
      await press(page, "button", "Drum pads");
    },
    shows: '[data-step="0"][aria-pressed="true"]',
    close: async (page) => {
      await press(page, "button", "Drum pads");
      await press(page, "radio", "Devices");
      for (let edit = 0; edit < 2; edit += 1) await press(page, "button", "Undo");
    },
  },
  {
    id: "sample-on-keys",
    open: async (page) => {
      await pointAt(page, LOOP_CLIP, { button: "right" });
      await pointAt(page, find("menuitem", "Play on keys"));
      await press(page, "button", "Loop keys FX 0 on");
    },
    shows: "::-p-text(Original note)",
    close: async (page) => {
      await press(page, "button", "Undo");
      await press(page, "button", "Collapse devices");
    },
  },
  {
    id: "on-screen-keyboard",
    open: (page) => press(page, "button", "On-screen keyboard"),
    shows: find("button", "Octave up"),
    close: (page) => press(page, "button", "On-screen keyboard"),
  },
  {
    id: "chat",
    open: async (page) => {
      await press(page, "button", "AI Chat");
      const prompt = await page.waitForSelector(find("textbox", "Composer prompt"));
      await prompt.type("Make the drums hit harder");
    },
    shows: find("button", "Hide Composer"),
  },
  {
    id: "chat-picture",
    open: async (page) => {
      await page.evaluate(async () => {
        const canvas = new OffscreenCanvas(400, 300);
        canvas.getContext("2d").fillRect(0, 0, 400, 150);
        const data = new DataTransfer();
        data.items.add(new File([await canvas.convertToBlob()], "cover.png", { type: "image/png" }));
        document
          .querySelector('[aria-label="Composer prompt"]')
          .dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true }));
      });
    },
    shows: find("button", "Remove picture 1"),
  },
  {
    id: "chat-offline",
    // Lighthouse would turn the browser's own offline mode off again.
    open: (page) =>
      page.evaluate(() => {
        Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
        window.dispatchEvent(new Event("offline"));
      }),
    shows: "::-p-text(You’re offline.)",
    close: (page) =>
      page.evaluate(() => {
        delete navigator.onLine;
        window.dispatchEvent(new Event("online"));
      }),
  },
  {
    id: "dictation",
    open: (page) => press(page, "button", "Dictate"),
    shows: find("button", "Edit before sending"),
    close: (page) => press(page, "button", "Cancel dictation"),
  },
  {
    id: "chat-add-menu",
    open: (page) => press(page, "button", "Add to message"),
    shows: find("menuitem", "Hum or sing"),
    close: escape,
  },
  {
    id: "chat-hum",
    open: startHum,
    shows: find("button", "Finish recording"),
    close: (page) => press(page, "button", "Cancel"),
  },
  {
    id: "chat-attached-audio",
    open: async (page) => {
      await startHum(page);
      // Past the count-in, so that there is something to keep.
      await new Promise((resolve) => setTimeout(resolve, 3000));
      await press(page, "button", "Finish recording");
    },
    shows: find("button", "Remove Hum 1"),
    close: (page) => press(page, "button", "Remove Hum 1"),
  },
  {
    id: "chat-queue",
    // A stopped reply leaves the next message waiting for the user.
    open: async (page) => {
      await press(page, "button", "Send message");
      const prompt = await page.waitForSelector(find("textbox", "Composer prompt"));
      await prompt.type("Then add a bassline");
      await press(page, "button", "Send after this reply");
      await press(page, "button", "Stop generation");
    },
    shows: find("button", "Send now"),
    close: (page) => press(page, "button", "Remove message"),
  },
  {
    id: "model-menu",
    open: (page) => press(page, "button", "Models: Gemini 4 Neon · Lyria 4"),
    shows: find("menuitemradio", "Gemini Helium $0.04"),
  },
  {
    id: "effort-menu",
    open: (page) => press(page, "menuitem", "Effort Low"),
    shows: find("menuitemradio", "Extra high"),
  },
  {
    id: "app-settings",
    open: (page) => press(page, "menuitem", "Add OpenAI, Claude, ElevenLabs, ACE Music, or Mureka key…"),
    shows: find("button", "Anthropic Claude"),
  },
  {
    id: "app-settings-key",
    open: (page) => press(page, "button", "OpenAI"),
    shows: find("textbox", "Base URL (optional)"),
  },
  {
    id: "app-settings-general",
    open: (page) => press(page, "tab", "General"),
    shows: find("combobox", "Appearance"),
  },
  {
    id: "app-settings-shortcuts",
    open: (page) => press(page, "tab", "Shortcuts"),
    shows: "kbd",
  },
  {
    id: "app-settings-music",
    open: (page) => press(page, "tab", "Music"),
    shows: find("combobox", "Music provider"),
  },
  {
    id: "app-settings-audio",
    open: (page) => press(page, "tab", "Audio"),
    shows: find("button", "Check level"),
  },
  {
    id: "app-settings-mcp",
    open: (page) => press(page, "tab", "MCP server"),
    shows: find("button", "Copy configuration"),
    close: escape,
  },
  {
    id: "every-track-color",
    open: async (page) => {
      const { length } = await page.$$(TRACK_HEADER);
      for (let index = length; index < TRACK_COLOR_COUNT; index += 1) {
        await dropFile(page, SONG_FILE);
        await page.waitForSelector(`${TRACK_HEADER}[data-track-index="${index}"]`);
      }
    },
    shows: `${TRACK_HEADER}[data-track-index="${TRACK_COLOR_COUNT - 1}"]`,
  },
  {
    id: "muted-tracks",
    open: (page) =>
      page.$$eval('[aria-label="Mute track"]', (buttons) => {
        for (const button of buttons) button.click();
      }),
    shows: ".editor-clip-row.is-inaudible",
  },
  {
    id: "ai-cost",
    // The audit pays for nothing, so the cost comes from a saved chat. In an app of its own,
    // because a reload asks to recover an autosaved song, in a dialog that nothing here answers.
    ownAppEnv: {},
    open: async (page) => {
      await reopenWithChat(page, {
        messages: [],
        cost: { chatUsd: 0.12, musicUsd: 0.3, hasUnpriced: true },
      });
      await press(page, "button", "AI cost: $0.42+");
    },
    shows: "::-p-text(Music models)",
  },
  {
    id: "chat-connect-splice",
    // Reloads too, so it also needs an app without a song.
    ownAppEnv: {},
    open: (page) =>
      reopenWithChat(page, {
        messages: [
          userMessage("Find a dusty drum loop"),
          {
            id: "reply",
            role: "assistant",
            parts: [
              {
                type: "tool-searchSplice",
                toolCallId: "search",
                state: "output-available",
                input: { query: "dusty drum loop" },
                output: { status: "splice-not-connected", message: "Splice is not connected." },
              },
            ],
          },
        ],
      }),
    shows: "::-p-text(Connect your Splice account)",
  },
  {
    id: "chat-from-outside",
    // Reloads too, so it also needs an app without a song.
    ownAppEnv: {},
    open: (page) =>
      reopenWithChat(page, { messages: [userMessage("Make the drums hit harder")], outsideIds: ["ask"] }),
    shows: find("button", "Let It Read Them"),
  },
  {
    id: "chat-fresh-start",
    // Reloads too, so it also needs an app without a song.
    ownAppEnv: {},
    open: (page) =>
      reopenWithChat(page, {
        messages: [
          { ...userMessage("Make the drums hit harder"), id: "earlier" },
          userMessage("Add a bassline"),
        ],
        chatEndIds: ["earlier"],
      }),
    shows: find("button", "Use them again"),
  },
  {
    id: "chat-went-back",
    // Reloads too, so it also needs an app without a song.
    ownAppEnv: {},
    open: async (page) => {
      await reopenWithChat(page, {
        messages: [],
        undone: {
          messages: [userMessage("Make the drums hit harder")],
          changes: ["Turned up “Drums” by 3 dB"],
        },
      });
      await press(page, "button", "Show 1 undone request");
    },
    shows: find("button", "Bring it all back"),
  },
  {
    id: "chat-restore-track",
    // Reloads too, so it also needs an app without a song.
    ownAppEnv: {},
    open: async (page) => {
      await page.evaluate(
        (song) => window.composer.chat.saveCheckpoint("ask", song),
        // The app starts with an empty song, so this one's track counts as deleted since.
        TAKES_PROJECT_FILE.project,
      );
      await reopenWithChat(page, {
        messages: [
          userMessage("Make the voice louder"),
          {
            id: "reply",
            role: "assistant",
            parts: [
              {
                type: "tool-mixTracks",
                toolCallId: "mix",
                state: "output-available",
                input: {},
                output: {
                  trackEdits: [{ id: "voice", kind: "edited", state: "x" }],
                },
              },
              { type: "text", text: "The voice is louder now." },
            ],
          },
        ],
      });
      await press(page, "button", "Restore a track");
    },
    shows: find("menuitem", "Voice"),
  },
  {
    id: "plugin-knobs",
    ownAppEnv: { HOME: PLUGIN_HOME },
    needsPlugin: true,
    open: async (page) => {
      await dropFile(page, SONG_FILE);
      await pointAt(page, find("button", "Select Keys"), { button: "right" });
      await press(page, "menuitem", "Reassign track");
      await press(page, "menuitem", PLUGIN_NAME);
      // The test plugin has no window. The audit would go to this notice, which closes the list.
      await press(page, "button", "Close notification");
      await press(page, "button", "Keys automation");
      await press(page, "button", "Choose a knob…");
    },
    shows: find("button", "Color"),
  },
  {
    id: "takes",
    ownAppEnv: {},
    hasTakesSong: true,
    open: async (page) => {
      await press(page, "button", "Open “Takes”");
      await pointAt(page, '[aria-label^="Loop on Voice"]');
      await press(page, "button", "More in the audio editor");
      await press(page, "button", "Hear take 1");
      await press(page, "button", "Stop");
      // It stops wherever the computer got to, which can be right on top of the ruler's "1".
      const playhead = await page.waitForSelector(find("slider", "Timeline playhead position"));
      await playhead.press("Home");
    },
    shows: find("slider", "Change from take 1 to take 2"),
  },
  {
    id: "chat-sign-in",
    // Without a key and signed out. Nothing asks this server for anything.
    ownAppEnv: { GEMINI_API_KEY: "", COMPOSER_SERVER_URL: "http://127.0.0.1:1" },
    open: (page) => press(page, "button", "AI Chat"),
    shows: find("button", "Continue with Google"),
  },
  {
    id: "publish-song",
    // Signed out, so it stops before the form.
    ownAppEnv: { COMPOSER_SERVER_URL: "http://127.0.0.1:1" },
    open: async (page) => {
      await dropFile(page, LOOP_FILE);
      await page.waitForSelector(find("group", "Loop track"));
      await press(page, "button", "Publish");
    },
    shows: "::-p-text(Sign in to publish your song)",
  },
  {
    id: "welcome",
    // Signed out, on the first launch. Still, so that the text is read at rest.
    ownAppEnv: { GEMINI_API_KEY: "", COMPOSER_SERVER_URL: "http://127.0.0.1:1" },
    isFirstLaunch: true,
    open: (page) =>
      page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]),
    shows: find("button", "Look around first"),
  },
  {
    id: "update-news",
    ownAppEnv: { COMPOSER_SERVER_URL: "http://127.0.0.1:1" },
    isAfterUpdate: true,
    open: (page) => press(page, "button", `New in ${desktopPackage.version}`),
    shows: find("button", "See all changes"),
  },
];
