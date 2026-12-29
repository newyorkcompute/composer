"use client";

import { useEffect, useEffectEvent, useState } from "react";

import { Button } from "@composer/ui/components/button";
import {
  cancelSpliceConnect,
  connectSplice,
  refreshSpliceConnection,
  useSpliceConnection,
} from "@/hooks/splice-connection";

/** Signs in to Splice without leaving the chat, then goes on with what the user asked for. */
export function ChatConnectSplice({ onContinue }: { onContinue: () => void }) {
  const { connected, connecting, error } = useSpliceConnection();
  /** Only a sign-in that started here goes on by itself. */
  const [startedHere, setStartedHere] = useState(false);

  useEffect(() => {
    // A failure is shown from the connection's own error.
    refreshSpliceConnection().catch(() => undefined);
  }, []);

  const goOn = useEffectEvent(onContinue);
  const isDone = startedHere && connected === true && !connecting;
  useEffect(() => {
    if (isDone) goOn();
  }, [isDone]);

  if (connected === null || isDone) return null;

  const start = () => {
    setStartedHere(true);
    void connectSplice();
  };
  return (
    <section
      aria-label="Connect Splice"
      className="grid gap-2 rounded-lg bg-popover p-3 text-xs text-muted-foreground"
    >
      <h3 className="text-sm font-medium text-foreground">
        {connected ? "Splice is connected" : "Connect your Splice account"}
      </h3>
      <p className="leading-5 text-pretty" role="status">
        {connected
          ? "Composer can go on with what you asked for."
          : connecting
            ? "Finish signing in to Splice in your browser. Composer then goes on by itself."
            : "Your browser opens so you can sign in. Searching is free. Downloads need a paid Splice plan."}
      </p>
      {error && !connected && (
        <p className="leading-5 text-pretty text-destructive" role="alert">
          {error}
        </p>
      )}
      <div>
        {connected ? (
          <Button type="button" size="sm" onClick={onContinue}>
            Continue
          </Button>
        ) : connecting ? (
          <Button type="button" variant="outline" size="sm" onClick={cancelSpliceConnect}>
            Cancel
          </Button>
        ) : (
          <Button type="button" size="sm" onClick={start}>
            Connect Splice
          </Button>
        )}
      </div>
    </section>
  );
}
