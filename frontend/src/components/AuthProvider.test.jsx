import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AuthProvider, useAuth } from "./AuthProvider";

function SignUpControl() {
  const { signUp } = useAuth();
  return (
    <button
      type="button"
      onClick={() => signUp({ email: "citizen@example.test", password: "password1", name: "Demo" })}
    >
      Register test account
    </button>
  );
}

describe("AuthProvider", () => {
  it("persists both tokens returned by registration", async () => {
    render(
      <AuthProvider>
        <SignUpControl />
      </AuthProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Register test account" }));

    await waitFor(() => {
      expect(window.localStorage.getItem("quickreach_auth_token")).toBe(
        "registered-access-token",
      );
      expect(window.localStorage.getItem("quickreach_refresh_token")).toBe(
        "registered-refresh-token",
      );
    });
  });
});
