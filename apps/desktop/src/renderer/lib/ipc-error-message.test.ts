import { describe, expect, it } from "vitest";
import { errorMessage, ipcErrorMessage } from "./ipc-error-message";

describe("ipcErrorMessage", () => {
  it("removes the wrapper Electron adds", () => {
    const wrap = (text: string) =>
      new Error(`Error invoking remote method 'file:import-audio': ${text}`);
    expect(ipcErrorMessage(wrap("ImportSizeError: Too big."))).toBe("Too big.");
    expect(ipcErrorMessage(wrap("Error: Error: twice"))).toBe("Error: twice");
  });

  it("returns null for errors from this process", () => {
    expect(ipcErrorMessage(new Error("Local"))).toBeNull();
  });
});

describe("errorMessage", () => {
  it("keeps local messages and falls back for anything else", () => {
    expect(errorMessage(new Error("Local"), "Fallback")).toBe("Local");
    expect(errorMessage("oops", "Fallback")).toBe("Fallback");
  });
});
