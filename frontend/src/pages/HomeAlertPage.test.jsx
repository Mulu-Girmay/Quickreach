import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { HomeAlertPage } from "./HomeAlertPage";

function renderHomeAlert() {
  return render(
    <MemoryRouter>
      <HomeAlertPage />
    </MemoryRouter>,
  );
}

describe("Home alert flow", () => {
  it("sends an alert even when GPS is unavailable", async () => {
    renderHomeAlert();

    fireEvent.click(screen.getByRole("button", { name: /send alert/i }));

    expect(
      await screen.findByRole("heading", { name: "Your alert has been sent" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Reference ending/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Track this alert" }),
    ).toHaveAttribute(
      "href",
      "/track/demo-incident-4821?token=demo-incident-access-token",
    );
  });

  it("lets a citizen share category and quick answers after alert submission", async () => {
    renderHomeAlert();
    fireEvent.click(screen.getByRole("button", { name: /send alert/i }));

    await screen.findByRole("heading", { name: "Your alert has been sent" });
    fireEvent.click(screen.getByRole("button", { name: "Fire" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Yes" })[0]);
    fireEvent.click(
      screen.getByRole("button", { name: "Share details with dispatch" }),
    );

    await waitFor(() => {
      expect(screen.getByText("Details shared with dispatch.")).toBeInTheDocument();
    });
  });

  it("cancels a just-sent alert during the five-second window", async () => {
    renderHomeAlert();
    fireEvent.click(screen.getByRole("button", { name: /send alert/i }));

    await screen.findByRole("heading", { name: "Your alert has been sent" });
    fireEvent.click(screen.getByRole("button", { name: "Cancel alert" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /send alert/i })).toBeInTheDocument();
    });
  });
});
