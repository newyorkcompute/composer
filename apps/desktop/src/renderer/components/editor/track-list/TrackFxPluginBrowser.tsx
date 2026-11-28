"use client";

import { useMemo, useState } from "react";
import { listPluginCatalog } from "@/lib/audio/plugin-host/plugin-registry";
import type { StoreAction } from "@/lib/project";
import { MAX_FX_RACK_PLUGINS } from "@composer/desktop/shared/plugins";

type TrackFxPluginBrowserProps = {
  trackId: string;
  locked: boolean;
  rackLength: number;
  dispatch: (action: StoreAction) => void;
};

export function TrackFxPluginBrowser({
  trackId,
  locked,
  rackLength,
  dispatch,
}: TrackFxPluginBrowserProps) {
  const [open, setOpen] = useState(false);
  const effects = useMemo(() => listPluginCatalog("effect"), []);
  const atCap = rackLength >= MAX_FX_RACK_PLUGINS;
  const disabled = locked || atCap;

  if (locked) return null;

  return (
    <div className="editor-track-fx-plugin-browser">
      <div className="editor-track-fx-plugin-browser-header">
        <h3 className="editor-track-fx-plugin-browser-title">Plugin rack</h3>
        <button
          type="button"
          className="editor-track-insert-reset"
          disabled={disabled}
          aria-expanded={open}
          aria-controls={`${trackId}-plugin-browser-list`}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? "Hide plugins" : "Add plugin"}
        </button>
      </div>
      {atCap ? (
        <p className="editor-track-fx-plugin-browser-note" role="note">
          Rack is full ({MAX_FX_RACK_PLUGINS} plugins).
        </p>
      ) : (
        <p className="editor-track-fx-plugin-browser-note">
          Hosted effects load after EQ → Compressor → Reverb.
        </p>
      )}
      {open && !atCap ? (
        <ul
          id={`${trackId}-plugin-browser-list`}
          className="editor-track-fx-plugin-browser-list"
        >
          {effects.map((plugin) => (
            <li key={plugin.id}>
              <button
                type="button"
                className="editor-track-fx-plugin-browser-item"
                disabled={!plugin.loadable}
                onClick={() => {
                  dispatch({
                    type: "ADD_TRACK_FX_PLUGIN",
                    trackId,
                    pluginId: plugin.id,
                  });
                  setOpen(false);
                }}
              >
                <span className="editor-track-fx-plugin-browser-item-name">
                  {plugin.name}
                </span>
                <span className="editor-track-fx-plugin-browser-item-meta">
                  {plugin.vendor}
                  {plugin.source === "user" ? " · User" : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
