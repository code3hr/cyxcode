import { Secrets } from "../secrets"
import { CyxWatch } from "../watch"

export namespace WatchSecret {
  export function redact(text: string) {
    const out = Secrets.redact(text)
    const detectors = Array.from(out.found.keys())
    return {
      content: out.content,
      redacted: detectors.length > 0,
      count: Array.from(out.found.values()).reduce((sum, item) => sum + item, 0),
      detectors,
    }
  }

  export async function scan(input: { source: string; text: string }) {
    const out = redact(input.text)
    if (out.redacted) {
      await CyxWatch.secret({
        source: input.source,
        detectors: out.detectors,
        count: out.count,
        bytes: Buffer.byteLength(input.text),
      })
    }
    return out
  }
}
