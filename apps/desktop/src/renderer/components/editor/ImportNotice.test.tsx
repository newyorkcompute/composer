// @vitest-environment jsdom
import "../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ImportNotice } from "./ImportNotice";

describe("ImportNotice", () => {
  it("shows progress without a way to dismiss it", () => {
    render(
      <ImportNotice
        notice={{ kind: "progress", message: "Importing loop.wav…" }}
        onDismiss={vi.fn()}
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("Importing loop.wav…");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows an error until it is dismissed", () => {
    const onDismiss = vi.fn();
    render(
      <ImportNotice notice={{ kind: "error", message: "No good." }} onDismiss={onDismiss} />,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("No good.");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss import error" }));
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("shows what an import lost without raising an alert", () => {
    const onDismiss = vi.fn();
    render(
      <ImportNotice notice={{ kind: "info", message: "No pedal." }} onDismiss={onDismiss} />,
    );
    expect(screen.getByRole("status")).toHaveTextContent("No pedal.");
    fireEvent.click(screen.getByRole("button", { name: "Dismiss import note" }));
    expect(onDismiss).toHaveBeenCalledOnce();
  });
});
