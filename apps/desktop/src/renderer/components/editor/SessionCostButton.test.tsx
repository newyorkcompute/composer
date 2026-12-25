// @vitest-environment jsdom
import "../../../test/setup-react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { NO_COST } from "../../../shared/session-cost";
import { SessionCostButton } from "./SessionCostButton";

describe("SessionCostButton", () => {
  it("stays out of the way until something was paid for", () => {
    const { container } = render(<SessionCostButton cost={NO_COST} />);
    expect(container.childElementCount).toBe(0);
  });

  it.each([
    [{ chatUsd: 0.004, musicUsd: 0, hasUnpriced: false }, "AI cost: <$0.01"],
    [{ chatUsd: 0.12, musicUsd: 0.3, hasUnpriced: false }, "AI cost: $0.42"],
    [{ chatUsd: 0.12, musicUsd: 0.3, hasUnpriced: true }, "AI cost: $0.42+"],
  ])("shows one total for %o", (cost, name) => {
    render(<SessionCostButton cost={cost} />);
    expect(screen.getByRole("button", { name })).toBeTruthy();
  });

  it("splits the total between chat and music when opened", async () => {
    render(<SessionCostButton cost={{ chatUsd: 0.12, musicUsd: 0.3, hasUnpriced: true }} />);
    fireEvent.click(screen.getByRole("button"));
    expect(await screen.findByText("$0.12")).toBeTruthy();
    expect(screen.getByText("$0.30")).toBeTruthy();
    expect(screen.getByText(/no published price/)).toBeTruthy();
  });
});
