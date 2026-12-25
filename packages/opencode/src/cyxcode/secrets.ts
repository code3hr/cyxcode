/**
 * Secret formats shared by everything that stores text or sends it to a model.
 * A detector with two groups keeps the first one, so the reader still sees which setting was hidden.
 * Every open end has a limit: without one, a long text that nearly matches takes minutes. For the same reason they
 * start at the telling word, not at what may stand before it.
 */
const value = String.raw`(?!process\.|import\.|os\.|env\.)(?=[^\s"']{0,200}\d)[A-Za-z0-9._~+/=-]{16,4096}(?![A-Za-z0-9._~+/=(-])`

const detectors: Array<[name: string, regex: RegExp]> = [
  [
    "private_key",
    /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----[\s\S]{0,20000}?-----END (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/g,
  ],
  ["anthropic_key", /\bsk-ant-[A-Za-z0-9_-]{20,}/g],
  ["api_key", /\bsk-(?=[A-Za-z_-]{0,200}\d)[A-Za-z0-9_-]{20,}/g],
  ["github_token", /\b(?:gh[pousr]_[A-Za-z0-9_]{30,}|github_pat_[A-Za-z0-9_]{40,})\b/g],
  ["gitlab_token", /\bglpat-[A-Za-z0-9_-]{20,}/g],
  ["google_key", /\bAIza[A-Za-z0-9_-]{35}/g],
  ["groq_key", /\bgsk_[A-Za-z0-9]{40,}/g],
  ["slack_token", /\bxox[abeprs]-[A-Za-z0-9-]{10,}/g],
  ["stripe_key", /\b[rs]k_live_[A-Za-z0-9]{20,}/g],
  ["npm_token", /\bnpm_[A-Za-z0-9]{36}/g],
  ["huggingface_token", /\bhf_[A-Za-z0-9]{30,}/g],
  ["aws_access_key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ["jwt", /\beyJ[A-Za-z0-9_-]{8,4000}\.[A-Za-z0-9_-]{8,8000}\.[A-Za-z0-9_-]{8,}/g],
  ["bearer_token", /\bBearer\s+[A-Za-z0-9._~+/=-]{24,}/g],
  ["url_credentials", /([a-z0-9]:\/\/[^\s:@/]{1,200}:)([^\s@/$<{[]{1,500})(?=@)/gi],
  // KEY=value lines, as in .env files, where even a short value is real. Tools add line numbers and diff signs.
  [
    "env_secret",
    /(^(?:<\w+>)?(?:[ \t]*(?:Line )?\d+[:|]|(?:[A-Za-z]:)?[^\s:=]+:\d+:|[+-])?[ \t]*(?:export[ \t]+)?[A-Z0-9_]{0,80}(?:PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|ACCESS_KEY|PRIVATE_KEY)[A-Z0-9_]{0,80}[ \t]*=[ \t]*["']?)((?!process\.|import\.|os\.|env\b|true\b|false\b|null\b|None\b)[^\s"'`()[\]{}<>$]{6,})(?=["';,]?[ \t]*(?:#.*)?$)/gm,
  ],
  [
    "named_secret",
    new RegExp(
      String.raw`((?:api[_-]?key|secret|token|password|passwd|access[_-]?key)["']?\s*[:=]\s*["']?)(${value})`,
      "gi",
    ),
  ],
]

// How people write one in a sentence: "my password for the shop is hunter2!". Needs a digit or a sign, so "the password
// is wrong" and "token: string" stay as they are.
const sets = String.raw`["'\x60]?(?:\s{0,4}(?::|=>?|->)\s{0,4}|(?:\s{1,4}(?:for|of|on)(?:\s{1,4}[\w'./-]{1,40}){1,5}?)?\s{1,4}(?:is|was)\s{0,4}:?\s{1,4})`
const word = String.raw`(?=\S{0,200}[A-Za-z])(?=\S{0,200}(?:\d|[!@#$%^&*+=?][^\s"'\x60,;.:!?)\]}]))`
const end = String.raw`(?=["'\x60)\]},;.:]{0,4}(?:\s|$))`
const pass = String.raw`(?:pass(?:word|wd|phrase|code)|pwd|secret)`
const token = String.raw`(?:api[ _-]?key|access[ _-]?key|secret[ _-]?key|token)`
// A quoted value ends at its quote, any other at a space, without the punctuation around it.
const forms = (name: string, label: string, min: number, link = sets): Array<[name: string, regex: RegExp]> => [
  ...["\"", "'", "`"].map((mark): [string, RegExp] => [
    name,
    new RegExp(String.raw`(${label}${link}${mark})${word}([^\s${mark}]{${min},200})(?=${mark})`, "gi"),
  ]),
  [name, new RegExp(String.raw`(${label}${link})(?!["'\x60])${word}(\S{${min},200}?)${end}`, "gi")],
]
const said: Array<[name: string, regex: RegExp]> = [
  ...forms("typed_secret", pass, 4),
  ...forms("typed_key", token, 8),
  ["typed_secret", new RegExp(String.raw`(${pass}${sets}["'\x60]?)(\d{4,200})${end}`, "gi")],
  // "Change the password to ...", but not "the password to server1".
  ...forms("typed_secret", String.raw`\b(?:change|set|reset|update)\s[^\n]{0,60}?${pass}`, 4, String.raw`(?:\s{1,4}(?:for|of|on)(?:\s{1,4}[\w'./-]{1,40}){1,5}?)?\s{1,4}to\s{0,4}:?\s{1,4}`),
  // An answer to the AI's own question.
  [
    "typed_secret",
    new RegExp(
      String.raw`("[^"\n]{0,300}\b(?:pass(?:word|wd|phrase|code)|pwd|api[ _-]?key|token|secret)\b[^"\n]{0,300}"=")(?=[^"\s]{0,200}[\d!@#$%^&*+=?])([^"\s]{4,200})(?=")`,
      "gi",
    ),
  ],
]

const FORMAT =
  /^(?:base(?:32|58|64)(?:url)?|sha-?\d+|md[45]|hmac(?:-?sha-?\d+)?|argon2(?:id|i|d)?|pbkdf2|oauth-?[12](?:\.0)?|utf-?8|aes-?\d+(?:-\w+)*|[rhep]s(?:256|384|512)|ed25519|x\.?509|v\d+(?:\.\d+)*)(?:-(?:encoded|hashed|encrypted|based|like|style))?$/i
const AMOUNT = /(?:^|[^A-Za-z])(?:TOKENS|MAX|MIN|LIMIT|COUNT|LENGTH|SIZE|TTL|EXPIRY|EXPIRES|TIMEOUT|BUDGET)(?:[^A-Za-z]|$)/i
// Settings that are about a secret but hold something else.
const ABOUT = /TOKENIZER\w*["'\s]*=|_(?:URL|URI|FILE|PATH|MODEL|HEADER|NAME)["'\s]*=["'\s]*$/
const VARIABLE = /^\$\{?(?:[A-Z_][A-Z0-9_]*|[a-z_][a-z0-9_]*(?:pass|pwd|key|token|secret|env)[a-z0-9_]*|(?:pass|pwd|key|token|secret|env)[a-z0-9_]*|[A-Za-z_.]+)\}?$|^\$\(/

/** What stands where a secret would, but is a variable, a path, code or the name of a format. */
function plain(name: string, label: string, value: string) {
  if (name === "url_credentials") return false
  if (/^\d+$/.test(value)) return AMOUNT.test(label) && !/(?:pass(?:word|wd|code)|pwd|secret)["'`\s:=]*$/i.test(label)
  if (FORMAT.test(value) || /^(?:process|import|os|env)\./.test(value)) return true
  if (name === "env_secret" && ABOUT.test(label) && !/[?@]|[A-Za-z0-9_-]{20,}/.test(value)) return true
  // In a settings file such a value is real: random keys can begin with a "/".
  if (!name.startsWith("typed")) return false
  if (/^https?:|^\.{1,2}[\\/]|^~[\\/]|^[A-Za-z]:[\\/]/.test(value)) return true
  if (/^\/[\w.-]+\//.test(value) && !/[\w+]{20,}/.test(value)) return true
  if (VARIABLE.test(value)) return true
  if (/^[[{(<]|^[\w$.]*\w\(|^[A-Z]\w*</.test(value) || /^&['A-Za-z_]+$/.test(value)) return true
  return name === "typed_key" && /^&|^[A-Za-z_$]+\d{0,2}(?:\.[A-Za-z_$]+\d{0,2})*$|^[\w.+-]+@[\w-]+\.[\w.]+$/.test(value)
}

/** Stands in for a hidden value and can be turned back into it, so it is never hidden a second time. */
export const HELD = /(?:CONFIDENTIAL|SECRET)_[0-9a-f]{10}(?![0-9a-f])/g

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

export namespace Secrets {
  /** The real value behind each stand-in. */
  export const names = new Map<string, string>()

  // How a value was written into a command, for example with a sign escaped.
  const placed = new Map<string, string>()

  export function place(id: string, text: string) {
    if (id.startsWith("SECRET_")) placed.set(text, id)
  }

  /** Text for a log on this computer: without what the user typed as a password or key. */
  export function veil(text: string) {
    const known = [...names].filter(([id]) => id.startsWith("SECRET_")).map(([id, value]): [string, string] => [value, id])
    const all = [...known, ...placed]
    const json = all.map(([value, id]): [string, string] => [JSON.stringify(value).slice(1, -1), id])
    return redact(cover(text, new Map([...json, ...all])), () => "[hidden]", true).content
  }

  /** Whether a value is unusual enough to hide wherever it turns up. "postgres" would change all kinds of text. */
  export const rare = (value: string) => value.length >= 16 || /^\d{8,}$/.test(value) || (value.length >= 6 && /[A-Za-z]/.test(value) && /[^A-Za-z_-]/.test(value))

  /** Hides values that are already known, wherever they turn up. */
  export function cover(text: string, values: Map<string, string>) {
    const list = [...values.keys()].filter((item) => rare(item) && text.includes(item))
    if (list.length === 0) return text
    const all = list.toSorted((a, b) => b.length - a.length).map(escape)
    // Not at the front: `mysql -phunter2!`.
    return text.replace(new RegExp(`(?:${all.join("|")})(?![A-Za-z0-9])`, "g"), (item) => values.get(item) ?? item)
  }

  export function redact(
    text: string,
    label = (name: string, count: number, _value: string) => `[REDACTED:${name}:${count}]`,
    typed = false,
  ) {
    const found = new Map<string, number>()
    const content = [...detectors, ...(typed ? said : [])].reduce(
      (out, [name, regex]) =>
        out.replace(regex, (match: string, ...rest: unknown[]) => {
          const pair = typeof rest[1] === "string" && typeof rest[0] === "string"
          const value = pair ? String(rest[1]) : match
          if (value.replace(HELD, "").length < value.length) return match
          if (pair && plain(name, String(rest[0]), value)) return match
          const count = (found.get(name) ?? 0) + 1
          found.set(name, count)
          return (pair ? rest[0] : "") + label(name, count, value)
        }),
      text,
    )
    return { content, found }
  }
}
