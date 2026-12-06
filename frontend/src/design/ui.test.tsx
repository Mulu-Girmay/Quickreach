import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Button, Modal, Switch } from "./ui";

describe("design system controls", () => {
  it("keeps a loading action disabled and exposes its state", () => {
    render(<Button loading>Send</Button>);

    expect(screen.getByRole("button", { name: /Send/ })).toBeDisabled();
    expect(screen.getByRole("status", { name: "Loading" })).toBeInTheDocument();
  });

  it("closes a dialog with Escape and restores focus", async () => {
    function DialogExample() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Open dialog
          </button>
          <Modal open={open} onClose={() => setOpen(false)} title="Confirm">
            Dialog content
          </Modal>
        </>
      );
    }
    render(<DialogExample />);

    const user = userEvent.setup();
    const trigger = screen.getByRole("button", { name: "Open dialog" });
    await user.click(trigger);
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog", { name: "Confirm" })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("exposes switch state to assistive technology", () => {
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} label="Availability" />);

    fireEvent.click(screen.getByRole("switch", { name: "Availability" }));

    expect(onChange).toHaveBeenCalledWith(true);
  });
});
