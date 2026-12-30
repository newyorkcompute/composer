"use client";

import { useState } from "react";
import type { AutomationChannel, StoreAction } from "@composer/song";
import { knobAutomationTarget, type AutomationTargetGroup } from "@composer/song/automation-targets";
import type { PluginKnob } from "@composer/song/track-inserts";
import { useInstalledPlugins } from "@/hooks/useTrackPlugins";
import { listPluginKnobs } from "@/lib/audio/plugin-workbench";
import { showAutomationLane } from "@/lib/editor/automation-lane-ui-store";
import { errorMessage } from "@/lib/ipc-error-message";

type ChannelPlugin = NonNullable<AutomationTargetGroup["plugin"]>;

/** The knobs of a plugin, or why they can't be read. */
export type KnobsOrProblem = { knobs: readonly PluginKnob[] } | { problem: string };

interface KnobChoice {
  plugin: ChannelPlugin;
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

  const soundOf = ({ insertId }: ChannelPlugin) => {
    if (insertId === undefined) return channel.plugin;
    const insert = channel.inserts.find(({ id }) => id === insertId);
    return insert?.type === "plugin" ? insert : undefined;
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
      setChoice({ plugin, read: null });
      void listPluginKnobs(found, sound)
        .then(
          (knobs): KnobsOrProblem => ({ knobs }),
          (error: unknown) => ({ problem: `${plugin.name} can’t be read: ${errorMessage(error, "it gave no reason")}.` }),
        )
        // Someone may have gone on to another plugin.
        .then((read) => setChoice((current) => (current?.plugin === plugin ? { plugin, read } : current)));
    },
    choose: ({ name, insertId }: ChannelPlugin, knob: PluginKnob) => {
      // The chat can have put another plugin there meanwhile.
      if (soundOf({ name, insertId })?.name !== name) return setChoice(null);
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
