import fs from "fs/promises"
import path from "path"
import { randomUUID } from "node:crypto"

export namespace Lock {
  const STALE = 30_000

  const locks = new Map<
    string,
    {
      readers: number
      writer: boolean
      waitingReaders: (() => void)[]
      waitingWriters: (() => void)[]
    }
  >()

  function get(key: string) {
    if (!locks.has(key)) {
      locks.set(key, {
        readers: 0,
        writer: false,
        waitingReaders: [],
        waitingWriters: [],
      })
    }
    return locks.get(key)!
  }

  function process(key: string) {
    const lock = locks.get(key)
    if (!lock || lock.writer || lock.readers > 0) return

    // Prioritize writers to prevent starvation
    if (lock.waitingWriters.length > 0) {
      const nextWriter = lock.waitingWriters.shift()!
      nextWriter()
      return
    }

    // Wake up all waiting readers
    while (lock.waitingReaders.length > 0) {
      const nextReader = lock.waitingReaders.shift()!
      nextReader()
    }

    // Clean up empty locks
    if (lock.readers === 0 && !lock.writer && lock.waitingReaders.length === 0 && lock.waitingWriters.length === 0) {
      locks.delete(key)
    }
  }

  export async function read(key: string): Promise<Disposable> {
    const lock = get(key)

    return new Promise((resolve) => {
      if (!lock.writer && lock.waitingWriters.length === 0) {
        lock.readers++
        resolve({
          [Symbol.dispose]: () => {
            lock.readers--
            process(key)
          },
        })
      } else {
        lock.waitingReaders.push(() => {
          lock.readers++
          resolve({
            [Symbol.dispose]: () => {
              lock.readers--
              process(key)
            },
          })
        })
      }
    })
  }

  export async function write(key: string): Promise<Disposable> {
    const lock = get(key)

    return new Promise((resolve) => {
      if (!lock.writer && lock.readers === 0) {
        lock.writer = true
        resolve({
          [Symbol.dispose]: () => {
            lock.writer = false
            process(key)
          },
        })
      } else {
        lock.waitingWriters.push(() => {
          lock.writer = true
          resolve({
            [Symbol.dispose]: () => {
              lock.writer = false
              process(key)
            },
          })
        })
      }
    })
  }

  /**
   * Write lock for a file that other CyxCode processes change too. Hold it only for one
   * read, change, and write: a lock older than 30 seconds counts as left behind by a crash.
   */
  export async function file(target: string): Promise<AsyncDisposable> {
    const local = await write(target)
    const lock = `${target}.lock`
    const token = randomUUID()
    try {
      await fs.mkdir(path.dirname(target), { recursive: true })
      while (true) {
        const code = await fs.writeFile(lock, token, { flag: "wx" }).then(
          () => undefined,
          (err: NodeJS.ErrnoException) => err.code,
        )
        if (!code) break
        // Windows reports EPERM or EBUSY while another process is deleting the lock
        if (code !== "EEXIST" && code !== "EPERM" && code !== "EBUSY") throw new Error(`Cannot lock ${target}: ${code}`)
        const stat = await fs.stat(lock).catch(() => undefined)
        if (!stat && code !== "EEXIST") await fs.access(path.dirname(target), fs.constants.W_OK)
        if (stat && Date.now() - stat.mtimeMs > STALE) {
          // Move it away first: only one waiting process can succeed
          const old = `${lock}.${token}`
          await fs.rename(lock, old).then(() => fs.rm(old, { force: true })).catch(() => {})
          continue
        }
        await new Promise((resolve) => setTimeout(resolve, 10 + Math.random() * 20))
      }
    } catch (err) {
      local[Symbol.dispose]()
      throw err
    }
    return {
      [Symbol.asyncDispose]: async () => {
        const owner = await fs.readFile(lock, "utf-8").catch(() => undefined)
        // Windows refuses while another process looks at the lock, and Bun ignores the retry options of `rm`.
        const drop = (left: number): Promise<void> =>
          fs.rm(lock, { force: true }).catch(async () => {
            if (left === 0) return
            await new Promise((resolve) => setTimeout(resolve, 20))
            return drop(left - 1)
          })
        if (owner === token) await drop(25)
        local[Symbol.dispose]()
      },
    }
  }
}
