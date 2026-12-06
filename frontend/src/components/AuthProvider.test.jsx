import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AuthProvider, useAuth } from "./AuthProvider";

function SignUpControl() {
  const { signUp, user } = useAuth();
  return (
    <div>
      <button
        type="button"
        onClick={() => signUp({ email: "citizen@example.test", password: "password1", name: "Demo" })}
      >
        Register test account
      </button>
      {user && <span>Signed in as {user.name}</span>}
    </div>
  );
}

describe("AuthProvider", () => {
  it("stores user profile without persisting JWTs in localStorage", async () => {
    render(
      <AuthProvider>
        <SignUpControl />
      </AuthProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Register test account" }));

    await waitFor(() => {
      expect(screen.getByText("Signed in as Demo Citizen")).toBeInTheDocument();
      expect(window.localStorage.getItem("quickreach_auth_token")).toBeNull();
      expect(window.localStorage.getItem("quickreach_refresh_token")).toBeNull();
      expect(window.localStorage.getItem("quickreach_auth_user")).toContain("Demo Citizen");
    });
  });
});
