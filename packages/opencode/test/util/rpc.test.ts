import { afterEach, expect, test } from "bun:test"
import { Rpc } from "../../src/util/rpc"

const scope = globalThis as { onmessage?: unknown; postMessage?: unknown }
const saved = { onmessage: scope.onmessage, postMessage: scope.postMessage }

afterEach(() => {
  scope.onmessage = saved.onmessage
  scope.postMessage = saved.postMessage
})

/** Join both ends in one thread: what one side posts, the other receives. */
function link<T extends Parameters<typeof Rpc.listen>[0]>(rpc: T) {
  const target = {
    onmessage: null as ((this: Worker, evt: MessageEvent) => unknown) | null,
    postMessage: (data: string) => void (scope.onmessage as (evt: { data: string }) => void)({ data }),
  }
  scope.postMessage = (data: string) => target.onmessage?.call({} as Worker, { data } as MessageEvent)
  Rpc.listen(rpc)
  return Rpc.client<T>(target)
}

test("returns the result of a request", async () => {
  expect(await link({ add: (input: number) => input + 1 }).call("add", 1)).toBe(2)
})

test("rejects a request that fails instead of leaving it waiting", async () => {
  const client = link({
    async busy(_: void) {
      throw new Error("port in use")
    },
    nested(_: void) {
      throw new Error("", { cause: new Error("address taken") })
    },
  })
  await expect(client.call("busy", undefined)).rejects.toThrow("port in use")
  await expect(client.call("nested", undefined)).rejects.toThrow("address taken")
})
