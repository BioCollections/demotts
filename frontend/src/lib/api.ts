/** Browser-side calls to this site's /api (forwarded to the backend by src/proxy.ts). */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    /** Machine-readable reason from the backend, e.g. INVALID_CREDENTIALS. */
    readonly code: string | undefined,
    message: string,
    /** The whole answer, for errors that carry more than a message. */
    readonly body: unknown = null,
  ) {
    super(message);
  }
}

const FALLBACK = "Something went wrong. Please try again.";

function messageFrom(body: unknown): { code?: string; message: string } {
  if (typeof body !== "object" || body === null) return { message: FALLBACK };
  const { code, message } = body as { code?: unknown; message?: unknown };
  // Validation errors arrive as a list; show the first.
  const text = Array.isArray(message) ? message[0] : message;
  return {
    code: typeof code === "string" ? code : undefined,
    message: typeof text === "string" && text ? text : FALLBACK,
  };
}

async function call<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, init);
  } catch {
    throw new ApiError(
      0,
      "NETWORK",
      "We could not reach the server. Check your connection and try again.",
    );
  }
  const parsed: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const { code, message } = messageFrom(parsed);
    throw new ApiError(response.status, code, message, parsed);
  }
  return parsed as T;
}

/** POSTs JSON to /api/<path> and returns the parsed answer. Throws ApiError. */
export const post = <T>(
  path: string,
  body: unknown = {},
  signal?: AbortSignal,
) =>
  call<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

/**
 * POSTs a form with files to /api/<path>. The browser sets the content type
 * and its boundary, so none is given here. Throws ApiError.
 */
export const postForm = <T>(
  path: string,
  form: FormData,
  signal?: AbortSignal,
) => call<T>(path, { method: "POST", body: form, signal });

/** DELETEs /api/<path> and returns the parsed answer. Throws ApiError. */
export const del = <T>(path: string, signal?: AbortSignal) =>
  call<T>(path, { method: "DELETE", signal });

/** GETs /api/<path>. Throws ApiError. */
export const get = <T>(path: string, signal?: AbortSignal) =>
  call<T>(path, { signal });

export const errorMessage = (error: unknown) =>
  error instanceof ApiError ? error.message : FALLBACK;
