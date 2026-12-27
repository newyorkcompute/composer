"use client";

import { useEffect, useRef, useState } from "react";
import { AudioWaveform, ExternalLink, Repeat, Search } from "lucide-react";

import { Button } from "@composer/ui/components/button";
import { EditorButton, LoopList } from "@/components/ui/editor-chrome";
import { Input } from "@composer/ui/components/input";
import { errorMessage } from "@/lib/ipc-error-message";
import {
  SPLICE_SOUND_MIME,
  type SpliceSearchRequest,
  type SpliceSearchResult,
  type SpliceSound,
  type SpliceSoundRef,
} from "../../../shared/splice";

const KINDS = [
  { kind: undefined, label: "All" },
  { kind: "loop", label: "Loops" },
  { kind: "one-shot", label: "One-Shots" },
] as const;

function describeSound({ bpm, key, durationSeconds, pack }: SpliceSound): string {
  return [
    bpm && `${bpm} BPM`,
    key,
    durationSeconds && `${durationSeconds} s`,
    pack,
  ]
    .filter(Boolean)
    .join(" · ");
}

function SpliceSoundRow({ sound, onListen }: { sound: SpliceSound; onListen: (page: string) => void }) {
  const { page } = sound;
  const Icon = sound.kind === "loop" ? Repeat : AudioWaveform;
  return (
    <li
      className="editor-browser-row"
      draggable
      onDragStart={(event) => {
        const ref: SpliceSoundRef = { id: sound.id, name: sound.name };
        event.dataTransfer.setData(SPLICE_SOUND_MIME, JSON.stringify(ref));
        event.dataTransfer.effectAllowed = "copy";
      }}
      title={`${sound.name}\nDrag onto the grid.`}
    >
      <Icon size={14} className="editor-browser-file-icon" aria-hidden />
      <span className="editor-browser-splice-text">
        <span className="editor-browser-row-name">{sound.name}</span>
        <span className="editor-browser-splice-meta">{describeSound(sound)}</span>
      </span>
      {page && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Listen to ${sound.name} on Splice`}
          title="Listen on Splice"
          onClick={() => onListen(page)}
        >
          <ExternalLink size={14} />
        </Button>
      )}
    </li>
  );
}

function ConnectSplice({
  connecting,
  onConnect,
  onCancel,
}: {
  connecting: boolean;
  onConnect: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
      <p className="text-sm font-medium">Splice</p>
      <p className="text-sm text-pretty text-muted-foreground">
        {connecting
          ? "Finish signing in to Splice in your browser."
          : "Search Splice’s sounds and drag them into your song. Searching is free. Downloads need a paid Splice plan."}
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={connecting ? onCancel : onConnect}
      >
        {connecting ? "Cancel" : "Connect Splice"}
      </Button>
    </div>
  );
}

export function SpliceBrowserPanel({ active }: { active: boolean }) {
  /** Null until Composer has looked. */
  const [connected, setConnected] = useState<boolean | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [query, setQuery] = useState("");
  const [asked, setAsked] = useState<SpliceSearchRequest | null>(null);
  const [found, setFound] = useState<SpliceSearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latestSearch = useRef(0);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    window.composer.splice.status().then(
      (status) => {
        if (!cancelled) setConnected(status.connected);
      },
      (cause: unknown) => {
        if (cancelled) return;
        setConnected(false);
        setError(errorMessage(cause, "Could not read the Splice sign-in."));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [active]);

  const connect = async () => {
    setConnecting(true);
    setError(null);
    try {
      setConnected((await window.composer.splice.connect()).connected);
    } catch (cause) {
      setError(errorMessage(cause, "Could not connect to Splice."));
    } finally {
      setConnecting(false);
    }
  };

  const disconnect = async () => {
    latestSearch.current += 1;
    setConnected((await window.composer.splice.disconnect()).connected);
    setFound(null);
    setAsked(null);
    setSearching(false);
  };

  const search = async (request: SpliceSearchRequest) => {
    const id = (latestSearch.current += 1);
    const more = request.page > 1;
    setAsked(request);
    setSearching(true);
    setError(null);
    if (!more) setFound(null);
    try {
      const result = await window.composer.splice.search(request);
      if (latestSearch.current !== id) return;
      setFound((before) => {
        if (!more || !before) return result;
        const shown = new Set(before.sounds.map((sound) => sound.id));
        const added = result.sounds.filter((sound) => !shown.has(sound.id));
        return { ...result, sounds: [...before.sounds, ...added] };
      });
    } catch (cause) {
      if (latestSearch.current !== id) return;
      setError(errorMessage(cause, "Splice could not be searched."));
      // So that "Show more" asks for the same page again.
      if (more) setAsked({ ...request, page: request.page - 1 });
      // Splice may have ended the sign-in.
      const status = await window.composer.splice.status().catch(() => null);
      if (status) setConnected(status.connected);
    } finally {
      if (latestSearch.current === id) setSearching(false);
    }
  };

  const listen = (page: string) => {
    window.composer.splice
      .openSoundPage(page)
      .catch((cause: unknown) => setError(errorMessage(cause, "Could not open Splice.")));
  };

  const kind = asked?.kind;
  return (
    <div className="editor-browser-panel">
      {connected && (
        <>
          <form
            className="editor-browser-header"
            onSubmit={(event) => {
              event.preventDefault();
              if (query.trim()) void search({ query: query.trim(), kind, page: 1 });
            }}
          >
            <div className="editor-browser-search">
              <Search size={14} aria-hidden />
              <Input
                value={query}
                maxLength={200}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Dusty drum loop, 90 BPM"
                aria-label="Search Splice"
                inset="start"
                spellCheck={false}
              />
            </div>
          </form>
          {asked && (
            <div className="editor-browser-nav">
              <div className="editor-browser-chips">
                {KINDS.map((option) => (
                  <EditorButton
                    key={option.label}
                    editor="browser-chip"
                    active={kind === option.kind}
                    aria-pressed={kind === option.kind}
                    onClick={() => void search({ ...asked, kind: option.kind, page: 1 })}
                  >
                    {option.label}
                  </EditorButton>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {error && (
        <div className="editor-browser-error" role="alert">
          <span className="min-w-0 flex-1">{error}</span>
          <Button type="button" variant="ghost" size="xs" onClick={() => setError(null)}>
            Dismiss
          </Button>
        </div>
      )}

      <LoopList>
        {connected === false && (
          <ConnectSplice
            connecting={connecting}
            onConnect={() => void connect()}
            onCancel={() => void window.composer.splice.cancelConnect()}
          />
        )}
        {connected && !found && (
          <p
            className="px-4 py-10 text-center text-sm text-pretty text-muted-foreground"
            role="status"
          >
            {searching ? "Searching Splice…" : "Describe a sound and press Enter."}
          </p>
        )}
        {connected && found && (
          <>
            <ul className="editor-browser-rows" aria-label="Splice sounds">
              {found.sounds.map((sound) => (
                <SpliceSoundRow key={sound.id} sound={sound} onListen={listen} />
              ))}
            </ul>
            {found.sounds.length === 0 && (
              <p className="px-4 py-10 text-center text-sm text-muted-foreground">
                Splice found nothing for this.
              </p>
            )}
            {found.hasMore && asked && (
              <div className="flex justify-center p-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={searching}
                  onClick={() => void search({ ...asked, page: asked.page + 1 })}
                >
                  {searching ? "Loading…" : "Show more"}
                </Button>
              </div>
            )}
          </>
        )}
      </LoopList>

      {connected && (
        <footer className="editor-browser-footer">
          <span className="min-w-0 flex-1 text-pretty">
            Dragging in a new sound uses 1 Splice credit.
          </span>
          <Button type="button" variant="ghost" size="xs" onClick={() => void disconnect()}>
            Disconnect
          </Button>
        </footer>
      )}
    </div>
  );
}
