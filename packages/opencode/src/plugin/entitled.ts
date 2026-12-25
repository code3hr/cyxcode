import path from "path"
import z from "zod"
import { Global } from "../global"
import { Installation } from "../installation"
import { Filesystem } from "../util/filesystem"
import { Hash } from "../util/hash"
import { Http } from "../util/http"
import { Log } from "../util/log"

/**
 * The models a sign-in may use, as the provider itself reports them. Plans and retirements change
 * without a CyxCode release, so the account is asked instead of a list kept in this code.
 */
export namespace Entitled {
  const log = Log.create({ service: "entitled" })
  const fresh = 10 * 60 * 1000

  /** Model id to the text it accepts, in tokens, when the provider says so. */
  export type List = Record<string, number | null>

  const Codex = z.object({
    models: z.array(
      z.object({
        slug: z.string(),
        visibility: z.string(),
        supported_in_api: z.boolean(),
        context_window: z.number().nullish(),
      }),
    ),
  })

  const Copilot = z.object({
    data: z.array(
      z.object({
        id: z.string(),
        model_picker_enabled: z.boolean(),
        policy: z.object({ state: z.string().optional() }).nullish(),
        capabilities: z
          .object({ limits: z.object({ max_prompt_tokens: z.number().optional() }).nullish() })
          .nullish(),
      }),
    ),
  })

  export function codex(input: unknown): List | undefined {
    const found = Codex.safeParse(input).data?.models.filter((item) => item.visibility === "list" && item.supported_in_api)
    // An empty answer is more likely a mistake than a plan without models.
    if (!found?.length) return
    return Object.fromEntries(found.map((item) => [item.slug, item.context_window ?? null]))
  }

  export function copilot(input: unknown): List | undefined {
    const found = Copilot.safeParse(input).data?.data
    if (!found?.length) return
    // Unlike above, nothing selectable is a real answer: a plan without chat models lists them all as off.
    return Object.fromEntries(
      found
        .filter((item) => item.model_picker_enabled && item.policy?.state !== "disabled")
        .map((item) => [item.id, item.capabilities?.limits?.max_prompt_tokens ?? null]),
    )
  }

  /**
   * The last answer is used at once and renewed in the background, so only the first start waits.
   * Undefined means unknown: the caller falls back to its own rule.
   */
  export async function get(input: {
    account: string
    url: string
    headers: Record<string, string>
    parse: (body: unknown) => List | undefined
  }) {
    // Read each time, not from Flag, so a test can switch it on.
    if (process.env.CYXCODE_DISABLE_MODELS_FETCH || process.env.CYXCODE_MODELS_PATH) return
    const file = path.join(Global.Path.cache, `account-models-${Hash.fast(input.url + input.account)}.json`)
    const last = await Filesystem.internal(() => Filesystem.readJson<{ time: number; list: List }>(file)).catch(() => undefined)
    if (last?.list && Date.now() - last.time < fresh) return last.list

    const load = Http.fetch(input.url, { headers: input.headers, signal: AbortSignal.timeout(5000) })
      .then(async (res) => {
        const list = res.ok ? input.parse(await res.json()) : undefined
        if (!list) {
          log.warn("no model list", { url: input.url, status: res.status })
          return
        }
        await Filesystem.internal(() => Filesystem.write(file, JSON.stringify({ time: Date.now(), list })))
        return list
      })
      .catch((error) => {
        log.warn("model list failed", { url: input.url, error })
        return undefined
      })
    return last?.list ?? (await load)
  }

  /** Providers may refuse a client version that looks old, and a local build has none. */
  export const version = () => Installation.VERSION.match(/^\d+\.\d+\.\d+/)?.[0] ?? "3.2.1"
}
