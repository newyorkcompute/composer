import { describe, expect, it } from "vitest";
import { getBuiltinPlugin, listBuiltinEffectPlugins } from "./builtin-plugins";
import {
  cloneFxRack,
  countEnabledFxRackPlugins,
  createPluginRackInstance,
  fxRackPlaybackSignature,
  movePluginRackInstance,
  removePluginRackInstance,
  updatePluginRackBypass,
  updatePluginRackParam,
} from "./plugins";

describe("plugin rack helpers", () => {
  it("creates instances with descriptor defaults", () => {
    const delay = getBuiltinPlugin("composer.builtin.delay");
    expect(delay).toBeDefined();
    const instance = createPluginRackInstance(delay!);
    expect(instance.pluginId).toBe("composer.builtin.delay");
    expect(instance.bypass).toBe(false);
    expect(instance.params.delayTime).toBe(0.25);
    expect(instance.params.feedback).toBe(0.35);
  });

  it("clamps params and updates bypass", () => {
    const delay = getBuiltinPlugin("composer.builtin.delay")!;
    const instance = createPluginRackInstance(delay);
    const rack = [instance];

    const bypassed = updatePluginRackBypass(rack, instance.instanceId, true);
    expect(bypassed?.[0]?.bypass).toBe(true);

    const updated = updatePluginRackParam(
      bypassed!,
      instance.instanceId,
      "wet",
      2,
      delay,
    );
    expect(updated?.[0]?.params.wet).toBe(1);

    const removed = removePluginRackInstance(updated!, instance.instanceId);
    expect(removed).toEqual([]);
  });

  it("reorders rack instances and fingerprints playback", () => {
    const delay = createPluginRackInstance(getBuiltinPlugin("composer.builtin.delay")!);
    const chorus = createPluginRackInstance(getBuiltinPlugin("composer.builtin.chorus")!);
    const rack = [delay, chorus];
    const moved = movePluginRackInstance(rack, delay.instanceId, 1);
    expect(moved?.map((entry) => entry.pluginId)).toEqual([
      "composer.builtin.chorus",
      "composer.builtin.delay",
    ]);
    expect(fxRackPlaybackSignature(moved!)).not.toBe(fxRackPlaybackSignature(rack));
    expect(countEnabledFxRackPlugins(moved!)).toBe(2);
    expect(cloneFxRack(moved!)[0]).not.toBe(moved![0]);
  });

  it("lists bundled effect plugins including third-party-style vendors", () => {
    const effects = listBuiltinEffectPlugins();
    expect(effects.some((plugin) => plugin.vendor === "Northwind Audio")).toBe(
      true,
    );
    expect(effects.every((plugin) => plugin.kind === "effect")).toBe(true);
  });
});
