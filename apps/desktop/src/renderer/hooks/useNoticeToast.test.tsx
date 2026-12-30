// @vitest-environment jsdom
import "../../test/setup-react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toaster } from "@composer/ui/components/toast";
import { expect, it, vi } from "vitest";
import { useNoticeToast, type Notice } from "./useNoticeToast";

function Harness({ notice, clear }: { notice: Notice | null; clear: (none: null) => void }) {
  useNoticeToast("import", notice, clear);
  return <Toaster />;
}

const PROGRESS: Notice = { kind: "progress", message: "Importing loop.wav…" };

it("turns progress, which can't be closed, into an error with a way on", async () => {
  const user = userEvent.setup();
  const clear = vi.fn();
  const onAction = vi.fn();
  const { rerender } = render(<Harness notice={PROGRESS} clear={clear} />);
  expect(await screen.findByText(PROGRESS.message)).toBeVisible();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();

  const failed: Notice = {
    kind: "error",
    message: "No plan.",
    action: { label: "See plans", onAction },
  };
  rerender(<Harness notice={failed} clear={clear} />);
  expect(await screen.findByText("No plan.")).toBeVisible();
  expect(screen.queryByText(PROGRESS.message)).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "See plans" }));
  expect(onAction).toHaveBeenCalledOnce();
  await waitFor(() => expect(clear).toHaveBeenCalledWith(null));
});

it("goes away with its notice, and can be closed", async () => {
  const user = userEvent.setup();
  const clear = vi.fn();
  const { rerender } = render(<Harness notice={PROGRESS} clear={clear} />);
  await screen.findByText(PROGRESS.message);
  rerender(<Harness notice={null} clear={clear} />);
  await waitFor(() => expect(screen.queryByText(PROGRESS.message)).not.toBeInTheDocument());

  rerender(<Harness notice={{ kind: "info", message: "No pedal." }} clear={clear} />);
  await screen.findByText("No pedal.");
  clear.mockClear();
  await user.click(screen.getByRole("button", { name: "Close notification" }));
  await waitFor(() => expect(clear).toHaveBeenCalledWith(null));
});

it("shows a notice once, even when what clears it changes", async () => {
  const user = userEvent.setup();
  const clear = vi.fn();
  const kept: Notice = { kind: "error", message: "No room." };
  const { rerender } = render(<Harness notice={kept} clear={vi.fn()} />);
  await screen.findByText("No room.");
  rerender(<Harness notice={kept} clear={clear} />);
  await user.click(screen.getByRole("button", { name: "Close notification" }));
  await waitFor(() => expect(clear).toHaveBeenCalledOnce());
  await waitFor(() => expect(screen.queryByRole("button")).not.toBeInTheDocument());
});

it("shows a changed notice in front of another one that stays", async () => {
  const clearPlugins = vi.fn();
  function Both({ plugins, report }: { plugins: Notice; report: Notice | null }) {
    useNoticeToast("plugins", plugins, clearPlugins);
    useNoticeToast("import", report, vi.fn());
    return <Toaster />;
  }
  const report: Notice = { kind: "info", message: "No pedal.", isKept: true };
  const { rerender } = render(
    <Both plugins={{ kind: "error", message: "Surge stopped." }} report={null} />,
  );
  await screen.findByText("Surge stopped.");
  rerender(<Both plugins={{ kind: "error", message: "Surge stopped." }} report={report} />);
  await screen.findByText("No pedal.");

  rerender(<Both plugins={{ kind: "error", message: "Serum stopped." }} report={report} />);
  expect(await screen.findByText("Serum stopped.")).toBeVisible();
  expect(clearPlugins).not.toHaveBeenCalled();
});
