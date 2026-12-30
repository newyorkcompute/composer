"use client";

import { useState } from "react";
import type { AutomationChannel, StoreAction } from "@composer/song";
import { knobAutomationTarget, type AutomationTargetGroup } from "@composer/song/automation-targets";
import { MAX_PLUGIN_KNOBS, type PluginKnob, type PluginSound } from "@composer/song/track-inserts";
import { useInstalledPlugins } from "@/hooks/useTrackPlugins";
import { listPluginKnobs } from "@/lib/audio/plugin-workbench";
import { showAutomationLane } from "@/lib/editor/automation-lane-ui-store";
import { errorMessage } from "@/lib/ipc-error-message";

type ChannelPlugin = NonNullable<AutomationTargetGroup["plugin"]>;

/** The knobs of a plugin, or why they can't be read. */
export type KnobsOrProblem = { knobs: readonly PluginKnob[] } | { problem: string };

interface KnobChoice {
  plugin: ChannelPlugin;
  /** What the knobs were read from. */
  sound: PluginSound;
  /** Null until they are there. */
  read: KnobsOrProblem | null;
}

/** Lets someone look through the knobs of a channel's plugins, and draw a curve for one. */
export function useKnobChoice(channel: AutomationChannel, dispatch: (action: StoreAction) => void) {
  const installed = useInstalledPlugins();
  const [choice, setChoice] = useState<KnobChoice | null>(null);
  /** Where to go on from after that: the target that was chosen, or the group of the plugin. */
  const [returnTo, setReturnTo] = useState<string | null>(null);

  const findInstalled = ({ name, insertId }: ChannelPlugin) => {
    const kind = insertId === undefined ? "instrument" : "effect";
    return installed.find((plugin) => plugin.name === name && plugin.kind === kind);
  };

  const soundOf = ({ insertId }: ChannelPlugin): PluginSound | undefined => {
    if (insertId === undefined) return channel.plugin;
    const insert = channel.inserts.find(({ id }) => id === insertId);
    return insert?.type === "plugin" ? insert : undefined;
  };

  /** The knob where it is now, as the chat or the user can have moved it since the list was read. */
  const readAgain = async (plugin: ChannelPlugin, sound: PluginSound, knob: PluginKnob) => {
    const found = findInstalled(plugin);
    const knobs = found ? await listPluginKnobs(found, sound).catch(() => []) : [];
    return knobs.find(({ id }) => id === knob.id);
  };

  return {
    choice,
    returnTo,
    canChoose: (plugin: ChannelPlugin) => findInstalled(plugin) !== undefined,
    start: (groupId: string, plugin: ChannelPlugin) => {
      const found = findInstalled(plugin);
      const sound = soundOf(plugin);
      if (!found || !sound) return;
      setReturnTo(groupId);
      setChoice({ plugin, sound, read: null });
      void listPluginKnobs(found, sound)
        .then(
          (knobs): KnobsOrProblem => ({ knobs }),
          (error: unknown) => ({ problem: `${plugin.name} can’t be read: ${errorMessage(error, "it gave no reason")}.` }),
        )
        // Someone may have gone on to another plugin.
        .then((read) => setChoice((current) => (current?.plugin === plugin ? { ...current, read } : current)));
    },
    choose: async ({ plugin, sound: readFrom }: KnobChoice, chosen: PluginKnob) => {
      const { name, insertId } = plugin;
      const sound = soundOf(plugin);
      const has = sound?.knobs?.some(({ id }) => id === chosen.id);
      const isFull = (sound?.knobs?.length ?? 0) >= MAX_PLUGIN_KNOBS;
      // The chat, Undo or a lock can have changed the plugin meanwhile.
      if (sound?.name !== name || (!has && (channel.locked || isFull))) return setChoice(null);
      const knob = has || sound === readFrom ? chosen : await readAgain(plugin, sound, chosen);
      if (!knob) return setChoice(null);
      const target = knobAutomationTarget(knob.id, insertId);
      dispatch({ type: "ADD_PLUGIN_KNOB", channelId: channel.id, insertId, knob });
      showAutomationLane(channel.id, target);
      setReturnTo(target);
      setChoice(null);
    },
    back: () => setChoice(null),
    reset: () => {
      setChoice(null);
      setReturnTo(null);
    },
  };
}
