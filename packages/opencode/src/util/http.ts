import { CyxWatch } from "@/cyxcode/watch"

type Body = BodyInit | FormData | null | undefined

function size(body: Body) {
  if (!body) return undefined
  if (typeof body === "string") return Buffer.byteLength(body)
  if (body instanceof URLSearchParams) return Buffer.byteLength(body.toString())
  if (body instanceof Blob) return body.size
  if (body instanceof ArrayBuffer) return body.byteLength
  if (ArrayBuffer.isView(body)) return body.byteLength
  if (body instanceof FormData) return undefined
  return undefined
}

export namespace Http {
  export function bodySize(body: Body) {
    return size(body)
  }

  export async function fetch(input: RequestInfo | URL, init?: RequestInit) {
    return send(new Request(input, init), init?.body)
  }

  /** Fetch an endpoint the user configured, such as a local model server. Block rules still apply. */
  export async function configured(input: RequestInfo | URL, init?: RequestInit) {
    return send(new Request(input, init), init?.body, true)
  }

  async function send(req: Request, body: Body, trusted?: boolean, hops = 0): Promise<Response> {
    const bytes = size(body)
    const guard = CyxWatch.enforce(
      {
        permission: "webfetch",
        patterns: [req.url],
        metadata: {
          url: req.url,
          method: req.method,
          bytes,
        },
      },
      { configured: trusted },
    )

    await CyxWatch.request({
      url: req.url,
      method: req.method,
      bytes,
      guard,
    })
    if (req.redirect !== "follow") return globalThis.fetch(req)

    // Follow redirects here so an allowed host cannot forward the request to a blocked one.
    const res = await globalThis.fetch(new Request(req, { redirect: "manual" }))
    const next = [301, 302, 303, 307, 308].includes(res.status) ? res.headers.get("location") : undefined
    if (!next) return res
    if (hops >= 20) throw new Error("Too many redirects")
    const url = new URL(next, req.url)
    const drop =
      (res.status === 303 && req.method !== "HEAD") || ([301, 302].includes(res.status) && req.method === "POST")
    if (!drop && body instanceof ReadableStream) throw new Error("Cannot replay a streamed body after a redirect")
    await res.body?.cancel()
    const same = url.origin === new URL(req.url).origin
    const headers = new Headers(req.headers)
    if (!same) ["authorization", "cookie", "proxy-authorization"].forEach((key) => headers.delete(key))
    if (body instanceof FormData) headers.delete("content-type")
    if (drop) ["content-type", "content-length", "content-encoding"].forEach((key) => headers.delete(key))
    return send(
      new Request(url, {
        method: drop ? "GET" : req.method,
        headers,
        body: drop ? undefined : body,
        signal: req.signal,
      }),
      drop ? undefined : body,
      trusted && same,
      hops + 1,
    )
  }
}
