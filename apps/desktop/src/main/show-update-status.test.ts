import { beforeEach, expect, it, vi } from "vitest";

import type { AppUpdateStatus } from "../shared/app-update";
import type { AppUpdates } from "./app-updates";
import { installUpdate, showUpdateStatus } from "./show-update-status";

const { showMessageBox } = vi.hoisted(() => ({ showMessageBox: vi.fn() }));
vi.mock("electron", () => ({ dialog: { showMessageBox } }));

const check = vi.fn<() => Promise<AppUpdateStatus>>();
const install = vi.fn(async () => undefined);
const show = () => showUpdateStatus({ check, install } as unknown as AppUpdates, "0.9.0");

/** What the person clicks: the first button, or the one that closes the message. */
const answer = (response: 0 | 1) => showMessageBox.mockResolvedValue({ response });

beforeEach(() => {
  vi.clearAllMocks();
  answer(0);
});

it.each([
  { kind: "ready", version: "0.10.0" },
  { kind: "misplaced", version: "0.10.0" },
  { kind: "manual", version: "0.10.0" },
] as const)("installs an update that is $kind only when asked to", async (status) => {
  check.mockResolvedValue(status);
  answer(1);
  await show();
  expect(install).not.toHaveBeenCalled();
  answer(0);
  await show();
  expect(install).toHaveBeenCalledOnce();
});

it.each([
  [{ kind: "none" }, "0.9.0"],
  [{ kind: "downloading", version: "0.10.0" }, "0.10.0"],
  [{ kind: "restarting", version: "0.10.0" }, "0.10.0"],
] as const)("has nothing to install while the update is %o", async (status, version) => {
  check.mockResolvedValue(status);
  await show();
  expect(JSON.stringify(showMessageBox.mock.lastCall)).toContain(version);
  expect(install).not.toHaveBeenCalled();
});

it.each([
  ["ready", 0],
  ["misplaced", 1],
  ["manual", 1],
] as const)("explains a %s update %i times when the Update button is pressed", async (kind, messages) => {
  const getStatus = () => ({ kind, version: "0.10.0" });
  await installUpdate({ getStatus, install } as unknown as AppUpdates, "0.9.0");
  expect(showMessageBox).toHaveBeenCalledTimes(messages);
  expect(install).toHaveBeenCalledOnce();
});

it("says so when it can't look for updates", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  check.mockRejectedValue(new Error("offline"));
  await show();
  expect(showMessageBox).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ type: "error" }));
  expect(install).not.toHaveBeenCalled();
  logged.mockRestore();
});
