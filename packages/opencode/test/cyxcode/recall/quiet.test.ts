import { expect, test } from "bun:test"
import path from "path"

const script = `
import { quiet } from ${JSON.stringify(path.resolve(import.meta.dir, "../../../src/cyxcode/recall/quiet.ts"))}
process.on("unhandledRejection", () => console.log("logged"))
process.on("uncaughtException", () => console.log("logged"))
const root = path.dirname(Bun.resolveSync("@xenova/transformers", ${JSON.stringify(import.meta.dir)}))
const dir = path.join(root.slice(0, root.lastIndexOf("@xenova")), "onnxruntime-web", "dist")
const ort = require(path.join(dir, "ort-web.node.js"))
ort.env.wasm.numThreads = 1
ort.env.wasm.wasmPaths = dir + "/"
const start = () => ort.InferenceSession.create(new Uint8Array([1, 2, 3])).catch(() => {})
await (process.argv.includes("quiet") ? quiet(start) : start())
process.on("unhandledRejection", () => {})
Promise.reject(new Error("small"))
await Bun.sleep(300)
console.log("alive")
`

async function run(...args: string[]) {
  const child = Bun.spawn([process.execPath, "-e", `import path from "path"\n${script}`, ...args], {
    cwd: path.resolve(import.meta.dir, "../../.."),
    stdout: "pipe",
    stderr: "ignore",
    // It hung once on Windows. The text then shows how far it came.
    timeout: 20000,
  })
  const [code, text] = await Promise.all([child.exited, new Response(child.stdout).text()])
  return { code, text }
}

test("the model's runtime does not turn a logged error into a crash", async () => {
  const [plain, safe] = await Promise.all([run(), run("quiet")])
  // Without this, the runtime no longer does it and `quiet` can go
  expect(plain.code).not.toBe(0)
  expect(plain.text).not.toContain("alive")
  expect(safe.text).toContain("logged")
  expect(safe.text).toContain("alive")
  expect(safe.code).toBe(0)
}, 30000)
