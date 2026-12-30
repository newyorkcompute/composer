// @vitest-environment jsdom
import "../../../test/setup-react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Toolbar } from "@ui-sdk/react/toolbar";
import { expect, it, vi } from "vitest";

import type { ComposerAccountStatus } from "../../../shared/composer-account";
import { mockComposerApi } from "../../../test/composer-api";
import { AccountButton } from "./AccountButton";

it("shows the picture of whoever is signed in, and opens their account", async () => {
  let report: (status: ComposerAccountStatus) => void = () => undefined;
  const getPicture = vi.fn().mockResolvedValue("data:image/png;base64,ana");
  const onOpenAccount = vi.fn();
  window.composer = mockComposerApi({
    account: {
      getPicture,
      onChange: (listener) => {
        report = listener;
        return () => undefined;
      },
    },
  });
  const { container } = render(<AccountButton onOpenAccount={onOpenAccount} />, {
    wrapper: Toolbar,
  });
  await act(async () => report({ isAvailable: true, email: null }));
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(getPicture).not.toHaveBeenCalled();

  await act(async () => report({ isAvailable: true, email: "ana@example.com" }));
  await waitFor(() =>
    expect(container.querySelector("img")).toHaveAttribute("src", "data:image/png;base64,ana"),
  );
  await userEvent.click(screen.getByRole("button", { name: "Composer account" }));
  expect(onOpenAccount).toHaveBeenCalledOnce();

  getPicture.mockResolvedValue(null);
  await act(async () => report({ isAvailable: true, email: "bo@example.com" }));
  expect(screen.getByRole("button")).toHaveTextContent("b");
});
