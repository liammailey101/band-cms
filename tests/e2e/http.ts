import { request } from "node:http";

export const baseUrl = new URL(process.env.E2E_BASE_URL ?? "http://localhost:3000");
export const platformDomain = process.env.PLATFORM_DOMAIN ?? "bandcms.localhost";

export type HttpResponse = { status: number; headers: Record<string, string | string[] | undefined>; body: string };

/** A request to the running app, as if sent to `host`. Redirects are not followed. */
export function send(
  host: string,
  path: string,
  options: {
    method?: string;
    form?: Record<string, string>;
    cookie?: string;
    origin?: string;
    headers?: Record<string, string>;
  } = {},
): Promise<HttpResponse> {
  const body = options.form ? new URLSearchParams(options.form).toString() : undefined;
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: baseUrl.hostname,
        port: baseUrl.port,
        path,
        method: options.method ?? (body ? "POST" : "GET"),
        headers: {
          host,
          ...(body ? { "content-type": "application/x-www-form-urlencoded" } : {}),
          ...(options.cookie ? { cookie: options.cookie } : {}),
          ...(options.origin ? { origin: options.origin } : {}),
          ...options.headers,
        },
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text }));
      },
    );
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

export function get(host: string, path: string) {
  return send(host, path);
}
