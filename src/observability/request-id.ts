/** Header that carries a request's id in and out of the app. */
export const REQUEST_ID_HEADER = "x-request-id";

/** The incoming request id if it is well formed, otherwise a new one. */
export function requestIdFrom(incoming: string | null) {
  return incoming && /^[\w-]{1,128}$/.test(incoming) ? incoming : crypto.randomUUID();
}
