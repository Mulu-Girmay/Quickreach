import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { IncidentTrackingPage } from "./IncidentTrackingPage";

vi.mock("../lib/socket/useSocket", () => ({ useSocket: vi.fn() }));

function renderTracking(path = "/track/demo-incident-1?token=demo-incident-access-token") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route
            path="/track/:incidentId"
            element={<IncidentTrackingPage />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Incident tracking page", () => {
  it("shows status, responder location, messages, and quick replies", async () => {
    renderTracking();

    expect(
      await screen.findByRole("heading", { name: /Alert QR-DENT-1/ }),
    ).toBeInTheDocument();
    expect(
      await screen.findByRole("heading", { name: "Abebe T." }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "Incident status timeline" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Need ambulance")).toBeInTheDocument();
  });

  it("shares quick replies with dispatch", async () => {
    renderTracking();
    const reply = await screen.findByRole("button", { name: "Need ambulance" });

    fireEvent.click(reply);

    await waitFor(() => {
      expect(screen.getAllByText("Need ambulance", { exact: true })).toHaveLength(2);
    });
  });

  it("does not load an incident when the access token is missing", async () => {
    renderTracking("/track/demo-incident-1");

    expect(
      await screen.findByText(/tracking link is incomplete/i),
    ).toBeInTheDocument();
  });

  it("confirms before notifying dispatch that help is no longer needed", async () => {
    renderTracking();
    await screen.findByRole("heading", { name: "Abebe T." });
    fireEvent.click(screen.getByRole("button", { name: "Cancel alert" }));

    expect(
      screen.getByRole("dialog", { name: "Cancel this alert?" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));

    expect(
      await screen.findByText("This alert was cancelled."),
    ).toBeInTheDocument();
  });
});
