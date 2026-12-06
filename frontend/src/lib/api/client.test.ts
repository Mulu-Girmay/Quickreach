import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { apiRequest } from "./client";
import { server } from "../../mocks/server";

describe("API client", () => {
  it("refreshes an expired access token and retries the original request", async () => {
    window.localStorage.setItem("quickreach_auth_token", "expired-access-token");
    window.localStorage.setItem("quickreach_refresh_token", "valid-refresh-token");
    server.use(
      http.get("*/api/protected", ({ request }) => {
        if (request.headers.get("authorization") === "Bearer renewed-access-token") {
          return HttpResponse.json({ ok: true });
        }
        return HttpResponse.json({ error: "Invalid token" }, { status: 401 });
      }),
      http.post("*/api/auth/refresh", () =>
        HttpResponse.json({
          token: "renewed-access-token",
          refreshToken: "rotated-refresh-token",
        }),
      ),
    );

    await expect(
      apiRequest<{ ok: boolean }>({ method: "GET", url: "/api/protected" }),
    ).resolves.toEqual({ ok: true });
    expect(window.localStorage.getItem("quickreach_auth_token")).toBe(
      "renewed-access-token",
    );
    expect(window.localStorage.getItem("quickreach_refresh_token")).toBe(
      "rotated-refresh-token",
    );
  });

  it("preserves the refresh token when the refresh service is temporarily unavailable", async () => {
    window.localStorage.setItem("quickreach_auth_token", "expired-access-token");
    window.localStorage.setItem("quickreach_refresh_token", "valid-refresh-token");
    server.use(
      http.get("*/api/protected", () =>
        HttpResponse.json({ error: "Invalid token" }, { status: 401 }),
      ),
      http.post("*/api/auth/refresh", () =>
        HttpResponse.json(
          { error: "Refresh service unavailable" },
          { status: 503 },
        ),
      ),
    );

    await expect(
      apiRequest({ method: "GET", url: "/api/protected" }),
    ).rejects.toThrow();
    expect(window.localStorage.getItem("quickreach_refresh_token")).toBe(
      "valid-refresh-token",
    );
  });
});
