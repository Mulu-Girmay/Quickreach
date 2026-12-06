import { apiRequest } from "./api/client";
import i18n from "./i18n";

const AUTH_TOKEN_KEY = "quickreach_auth_token";

export async function apiFetch(path, options = {}) {
  const { body, auth = true, ...rest } = options;

  if (auth) {
    const token = localStorage.getItem(AUTH_TOKEN_KEY);
    if (!token) throw new Error(i18n.t("auth.sessionRequired"));
  }

  return apiRequest({
    ...rest,
    url: path,
    data: body,
    skipAuth: !auth,
  });
}
