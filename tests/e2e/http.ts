import { request } from "node:http";

export const baseUrl = new URL(process.env.E2E_BASE_URL ?? "http://localhost:3000");
export const platformDomain = process.env.PLATFORM_DOMAIN ?? "bandcms.localhost";

export type HttpResponse = { status: number; headers: Record<string, string | string[] | undefined>; body: string; bytes: Buffer };

/** A request to the running app, as if sent to `host`. Redirects are not followed. `multipart` sends files. */
export async function send(
  host: string,
  path: string,
  options: {
    method?: string;
    /** A list posts the field once per value, in order, as repeated form fields do. */
    form?: Record<string, string | string[]>;
    multipart?: FormData;
    /** A raw body, such as JSON; set its content-type in `headers`. */
    body?: string;
    cookie?: string;
    origin?: string;
    headers?: Record<string, string>;
  } = {},
): Promise<HttpResponse> {
  let body: string | Buffer | undefined = options.form
    ? new URLSearchParams(Object.entries(options.form).flatMap(([name, value]) => (Array.isArray(value) ? value : [value]).map((v) => [name, v]))).toString()
    : undefined;
  let contentType = body ? "application/x-www-form-urlencoded" : undefined;
  if (options.body !== undefined) body = options.body;
  if (options.multipart) {
    const encoded = new Request("http://encode.invalid/", { method: "POST", body: options.multipart });
    body = Buffer.from(await encoded.arrayBuffer());
    contentType = encoded.headers.get("content-type") ?? undefined;
  }
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: baseUrl.hostname,
        port: baseUrl.port,
        path,
        method: options.method ?? (body ? "POST" : "GET"),
        headers: {
          host,
          ...(contentType ? { "content-type": contentType } : {}),
          // As browsers do for forms; the app refuses uploads of unstated size.
          ...(body !== undefined ? { "content-length": String(Buffer.byteLength(body)) } : {}),
          ...(options.cookie ? { cookie: options.cookie } : {}),
          ...(options.origin ? { origin: options.origin } : {}),
          ...options.headers,
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const bytes = Buffer.concat(chunks);
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: bytes.toString("utf8"), bytes });
        });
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
