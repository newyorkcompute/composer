"use client";

import {
  resolvePluginDescriptor,
} from "@/lib/audio/plugin-host/plugin-registry";
import type { StoreAction } from "@/lib/project";
import type { PluginRackInstance } from "@composer/desktop/shared/plugins";
import { TrackFxPluginParamSlider } from "./TrackFxPluginParamSlider";

type TrackFxPluginSectionProps = {
  trackId: string;
  trackName: string;
  instance: PluginRackInstance;
  locked: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  index: number;
  dispatch: (action: StoreAction) => void;
};

export function TrackFxPluginSection({
  trackId,
  trackName,
  instance,
  locked,
  canMoveUp,
  canMoveDown,
  index,
  dispatch,
}: TrackFxPluginSectionProps) {
  const descriptor = resolvePluginDescriptor(instance.pluginId);
  const title = descriptor?.name ?? instance.pluginId;
  const vendor = descriptor?.vendor;
  const enabled = !instance.bypass;
  const disabled = locked;

  return (
    <section
      className="editor-track-insert-slot"
      aria-labelledby={`${trackId}-${instance.instanceId}-heading`}
    >
      <div className="editor-track-insert-slot-header">
        <div className="editor-track-fx-plugin-title-block">
          <h3
            id={`${trackId}-${instance.instanceId}-heading`}
            className="editor-track-insert-slot-title"
          >
            {title}
          </h3>
          {vendor ? (
            <p className="editor-track-fx-plugin-vendor">{vendor}</p>
          ) : null}
        </div>
        <div className="editor-track-insert-slot-actions">
          <button
            type="button"
            className="editor-track-insert-toggle"
            disabled={disabled}
            aria-pressed={enabled}
            aria-label={`${enabled ? "Disable" : "Enable"} ${title}`}
            onClick={() => {
              if (disabled) return;
              dispatch({
                type: "SET_TRACK_FX_PLUGIN_BYPASS",
                trackId,
                instanceId: instance.instanceId,
                bypass: enabled,
              });
            }}
          >
            {enabled ? "Enabled" : "Bypassed"}
          </button>
          <button
            type="button"
            className="editor-track-insert-reset"
            disabled={disabled || !canMoveUp}
            aria-label={`Move ${title} earlier in chain`}
            onClick={() => {
              if (disabled || !canMoveUp) return;
              dispatch({
                type: "MOVE_TRACK_FX_PLUGIN",
                trackId,
                instanceId: instance.instanceId,
                toIndex: index - 1,
              });
            }}
          >
            Up
          </button>
          <button
            type="button"
            className="editor-track-insert-reset"
            disabled={disabled || !canMoveDown}
            aria-label={`Move ${title} later in chain`}
            onClick={() => {
              if (disabled || !canMoveDown) return;
              dispatch({
                type: "MOVE_TRACK_FX_PLUGIN",
                trackId,
                instanceId: instance.instanceId,
                toIndex: index + 1,
              });
            }}
          >
            Down
          </button>
          <button
            type="button"
            className="editor-track-insert-reset"
            disabled={disabled}
            aria-label={`Remove ${title}`}
            onClick={() => {
              if (disabled) return;
              dispatch({
                type: "REMOVE_TRACK_FX_PLUGIN",
                trackId,
                instanceId: instance.instanceId,
              });
            }}
          >
            Remove
          </button>
        </div>
      </div>
      <p className="editor-track-insert-slot-status" aria-live="polite">
        {enabled ? "Active in plugin rack" : "Bypassed (dry)"}
      </p>
      <div className="editor-track-insert-params">
        {(descriptor?.params ?? []).map((spec) => {
          const value = instance.params[spec.name];
          if (typeof value !== "number") return null;
          return (
            <TrackFxPluginParamSlider
              key={spec.name}
              trackId={trackId}
              trackName={trackName}
              instanceId={instance.instanceId}
              pluginName={title}
              spec={spec}
              value={value}
              disabled={disabled}
              onCommit={(nextValue) => {
                dispatch({
                  type: "SET_TRACK_FX_PLUGIN_PARAM",
                  trackId,
                  instanceId: instance.instanceId,
                  param: spec.name,
                  value: nextValue,
                });
              }}
            />
          );
        })}
      </div>
    </section>
  );
}
