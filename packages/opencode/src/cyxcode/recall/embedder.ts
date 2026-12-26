import fs from "fs"
import { Log } from "@/util/log"
import { cacheDir } from "./paths"
import { RECALL_DIM, RECALL_MODEL } from "./types"
import { RecallError } from "./errors"
import { RecallState } from "./state"
import { quiet } from "./quiet"
import { embedBatch as sidecarBatch, stop as stopSidecar } from "./sidecar"

const log = Log.create({ service: "cyxcode-recall-embedder" })

type EmbedFn = (texts: string[]) => Promise<Float32Array[]>

type EmbedderState = {
  disabled: boolean
  warmed: boolean
  pipelinePromise: Promise<EmbedFn> | null
}

const g = globalThis as any
if (!g.__cyxcode_recall_embedder) {
  g.__cyxcode_recall_embedder = { disabled: false, warmed: false, pipelinePromise: null } as EmbedderState
}
const state: EmbedderState = g.__cyxcode_recall_embedder

function getStub(): ((texts: string[]) => Float32Array[] | Promise<Float32Array[]>) | null {
  return (g.__cyxcode_recall_embedder_stub as any) ?? null
}

async function loadPipeline(): Promise<EmbedFn> {
  if (state.disabled) throw new RecallError("embedder-disabled")
  if (state.pipelinePromise) return state.pipelinePromise
  state.pipelinePromise = (async () => {
    try {
      if (typeof Bun !== "undefined" && process.platform === "win32") {
        const fn: EmbedFn = async (texts) => sidecarBatch(texts)
        return fn
      }

      const dir = cacheDir()
      try { fs.mkdirSync(dir, { recursive: true }) } catch {}

      const rel = process.release.name
      if (typeof Bun !== "undefined" && rel === "node") process.release.name = "bun"
      const mod: any = await import("@xenova/transformers")
      if (typeof Bun !== "undefined" && process.release.name !== rel) process.release.name = rel
      mod.env.cacheDir = dir
      mod.env.allowLocalModels = true
      // Bun cannot start the runtime's worker threads, and their failure is an uncaught exception.
      mod.env.backends.onnx.wasm.numThreads = 1
      const pipe: any = await quiet(() => mod.pipeline("feature-extraction", RECALL_MODEL, { quantized: true }))

      const fn: EmbedFn = async (texts) => {
        if (texts.length === 0) return []
        const out = await pipe(texts, { pooling: "mean", normalize: true })
        // Force Float32 regardless of the backing TypedArray the library returns.
        const data = Float32Array.from(out.data as ArrayLike<number>)
        if (data.length !== texts.length * RECALL_DIM) {
          throw new Error(
            `embedder: unexpected output length ${data.length}, expected ${texts.length * RECALL_DIM}`,
          )
        }
        const rows: Float32Array[] = []
        for (let i = 0; i < texts.length; i++) {
          rows.push(data.slice(i * RECALL_DIM, (i + 1) * RECALL_DIM))
        }
        return rows
      }
      return fn
    } catch (e) {
      if (typeof Bun !== "undefined" && process.release.name !== "node") process.release.name = "node"
      state.disabled = true
      state.pipelinePromise = null
      log.warn("recall: embedder disabled (model load failed)", {
        error: e instanceof Error ? e.message : String(e),
      })
      throw new RecallError("model-load-failed", { cause: e })
    }
  })()
  return state.pipelinePromise
}

export function isDisabled(): boolean {
  return state.disabled
}

export function isWarmed(): boolean {
  return state.warmed
}

export function disable(reason?: string) {
  state.disabled = true
  if (reason) log.warn("recall: embedder manually disabled", { reason })
}

export async function embed(text: string): Promise<Float32Array> {
  const batch = await embedBatch([text])
  return batch[0]
}

export async function embedBatch(texts: string[]): Promise<Float32Array[]> {
  if (texts.length === 0) return []
  const project = RecallState.get()
  const fn = getStub() ?? (await loadPipeline())
  const rows = await fn(texts)
  state.warmed = true
  // The project can close while the model runs; its callers must not write afterwards.
  if (project.closed) throw new RecallError("project-closed")
  return rows
}

export async function warmup(): Promise<void> {
  try {
    await embed("warmup")
  } catch {
    // already logged inside loadPipeline; swallow here
  }
}

export async function shutdown(): Promise<void> {
  await stopSidecar()
}
