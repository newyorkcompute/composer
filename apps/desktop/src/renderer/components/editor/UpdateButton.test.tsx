// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toolbar } from "@ui-sdk/react/toolbar";
import { expect, it, vi } from "vitest";

import type { AppUpdateStatus } from "../../../shared/app-update";
import { mockComposerApi } from "../../../test/composer-api";
import { UpdateButton } from "./UpdateButton";

it("appears once an update waits for a restart", async () => {
  let report: (status: AppUpdateStatus) => void = () => undefined;
  const install = vi.fn();
  window.composer = mockComposerApi({
    updates: {
      install,
      onChange: (listener) => {
        report = listener;
        return () => undefined;
      },
    },
  });
  render(<UpdateButton />, { wrapper: Toolbar });

  await act(async () => report({ kind: "downloading", version: "0.2.0" }));
  expect(screen.queryByRole("button")).not.toBeInTheDocument();

  await act(async () => report({ kind: "ready", version: "0.2.0" }));
  await userEvent.click(screen.getByRole("button", { name: "Update" }));
  expect(install).toHaveBeenCalledOnce();

  await act(async () => report({ kind: "restarting", version: "0.2.0" }));
  await userEvent.click(screen.getByRole("button", { name: "Restarting…" }));
  expect(install).toHaveBeenCalledOnce();
});
