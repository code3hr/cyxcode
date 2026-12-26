import type { Argv, InferredOptionTypes } from "yargs"
import { Config } from "../config/config"
import { UI } from "./ui"

const options = {
  port: {
    type: "number" as const,
    describe: "port to listen on",
    default: 0,
  },
  hostname: {
    type: "string" as const,
    describe: "hostname to listen on",
    default: "127.0.0.1",
  },
  mdns: {
    type: "boolean" as const,
    describe: "enable mDNS service discovery (defaults hostname to 0.0.0.0)",
    default: false,
  },
  "mdns-domain": {
    type: "string" as const,
    describe: "custom domain name for mDNS service (default: cyxcode.local)",
    default: "cyxcode.local",
  },
  cors: {
    type: "string" as const,
    array: true,
    describe: "additional domains to allow for CORS",
    default: [] as string[],
  },
}

export type NetworkOptions = InferredOptionTypes<typeof options>

export function withNetworkOptions<T>(yargs: Argv<T>) {
  return yargs.options(options)
}

// Tells why nobody can attach to this address, or nothing if a CyxCode server answers there.
export async function refusal(url: string, headers?: Record<string, string>) {
  if (!/^https?:\/\//.test(url)) return `The address must start with http:// or https://, for example http://${url}`
  const reply = await fetch(url.replace(/\/+$/, "") + "/global/health", {
    headers,
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined)
  if (reply?.status === 401)
    return `The server at ${url} did not accept the password. Pass it with --password or set CYXCODE_SERVER_PASSWORD.`
  const body = await reply?.json().catch(() => undefined)
  if (body?.healthy) return
  return `No CyxCode server answers at ${url}. Start one with: cyxcode serve`
}

// Both "--port 80" and "--port=80"
const given = (flag: string) => process.argv.some((item) => item === flag || item.startsWith(flag + "="))

export async function resolveNetworkOptions(args: NetworkOptions) {
  const config = await Config.global()
  const portExplicitlySet = given("--port")
  const hostnameExplicitlySet = given("--hostname")
  const mdnsExplicitlySet = given("--mdns")
  const mdnsDomainExplicitlySet = given("--mdns-domain")

  const mdns = mdnsExplicitlySet ? args.mdns : (config?.server?.mdns ?? args.mdns)
  const mdnsDomain = mdnsDomainExplicitlySet ? args["mdns-domain"] : (config?.server?.mdnsDomain ?? args["mdns-domain"])
  const port = portExplicitlySet ? args.port : (config?.server?.port ?? args.port)
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    UI.error("The port must be a whole number from 0 to 65535")
    process.exit(1)
  }
  const hostname = hostnameExplicitlySet
    ? args.hostname
    : mdns && !config?.server?.hostname
      ? "0.0.0.0"
      : (config?.server?.hostname ?? args.hostname)
  const configCors = config?.server?.cors ?? []
  const argsCors = Array.isArray(args.cors) ? args.cors : args.cors ? [args.cors] : []
  const cors = [...configCors, ...argsCors]
  const username = process.env.CYXCODE_SERVER_USERNAME ?? config?.server?.username
  const password = process.env.CYXCODE_SERVER_PASSWORD ?? config?.server?.password

  return { hostname, port, mdns, mdnsDomain, cors, username, password }
}
