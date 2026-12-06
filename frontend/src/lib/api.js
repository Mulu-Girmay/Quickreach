import { apiRequest } from "./api/client";

export async function apiFetch(path, options = {}) {
  const { body, auth = true, ...rest } = options;

  return apiRequest({
    ...rest,
    url: path,
    data: body,
    skipAuth: !auth,
  });
}
