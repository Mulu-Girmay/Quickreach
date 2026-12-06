import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { apiRequest } from "./client";
import { server } from "../../mocks/server";

describe("API client", () => {
  beforeEach(() => {
    document.cookie = "quickreach_csrf_token=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/";
  });

  it("refreshes an expired cookie session, sends CSRF header, and retries the original request", async () => {
    document.cookie = "quickreach_csrf_token=csrf-secret-123; path=/";
    let refreshed = false;
    let refreshCsrfHeader: string | null = null;
    server.use(
      http.get("*/api/protected", () => {
        if (refreshed) {
          return HttpResponse.json({ ok: true });
        }
        return HttpResponse.json({ error: "Invalid token" }, { status: 401 });
      }),
      http.post("*/api/auth/refresh", ({ request }) => {
        refreshCsrfHeader = request.headers.get("x-csrf-token");
        refreshed = true;
        return HttpResponse.json({ refreshed: true });
      }),
    );

    await expect(
      apiRequest<{ ok: boolean }>({ method: "GET", url: "/api/protected" }),
    ).resolves.toEqual({ ok: true });
    expect(refreshCsrfHeader).toBe("csrf-secret-123");
    expect(window.localStorage.getItem("quickreach_auth_token")).toBeNull();
    expect(window.localStorage.getItem("quickreach_refresh_token")).toBeNull();
  });

  it("preserves user cache when the refresh service is temporarily unavailable", async () => {
    window.localStorage.setItem("quickreach_auth_user", JSON.stringify({ id: "u1" }));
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
    expect(window.localStorage.getItem("quickreach_auth_user")).toBeTruthy();
  });

  it("maps raw HTTP 404 errors without a JSON body to a user-friendly message", async () => {
    server.use(
      http.get("*/api/missing-endpoint", () =>
        new HttpResponse("Not found", { status: 404 }),
      ),
    );

    await expect(
      apiRequest({ method: "GET", url: "/api/missing-endpoint" }),
    ).rejects.toThrow("The requested service or record could not be found");
  });
});
