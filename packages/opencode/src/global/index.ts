import fs from "fs"
import { xdgData, xdgCache, xdgConfig, xdgState } from "xdg-basedir"
import path from "path"
import os from "os"

const app = "cyxcode"

const data = path.join(xdgData!, app)
const cache = path.join(xdgCache!, app)
const config = path.join(xdgConfig!, app)
const state = path.join(xdgState!, app)

export namespace Global {
  export const Path = {
    // Allow home override for test isolation
    get home() {
      return process.env.CYXWIZ_TEST_HOME || process.env.CYXCODE_TEST_HOME || os.homedir()
    },
    data,
    bin: path.join(cache, "bin"),
    log: path.join(data, "log"),
    cache,
    config,
    state,
  }
}

// This runs while the program is still loading. It must stay synchronous and use plain `fs`: awaiting here, or
// loading CyxWatch through Filesystem, can run other modules before the ones they depend on.
for (const dir of [Global.Path.data, Global.Path.config, Global.Path.state, Global.Path.log, Global.Path.bin])
  fs.mkdirSync(dir, { recursive: true })

const CACHE_VERSION = "21"
const stamp = path.join(Global.Path.cache, "version")

if (!fs.existsSync(stamp) || fs.readFileSync(stamp, "utf8") !== CACHE_VERSION) {
  try {
    for (const item of fs.readdirSync(Global.Path.cache))
      fs.rmSync(path.join(Global.Path.cache, item), { recursive: true, force: true })
  } catch {}
  fs.writeFileSync(stamp, CACHE_VERSION)
}
