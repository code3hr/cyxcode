import { createMemo, createSignal, For, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { watchApi, type WatchPolicy } from "../api/client"
import { act, Drawer, Empty, Load, Panel, Pick, plural, Sure, tell, useQuery } from "../ui"
import { Verdict, verdicts } from "../watch"

type Rule = WatchPolicy["rules"][number]
type Lists = "path" | "cmd" | "host" | "pattern" | "method" | "flags"
type Sizes = "bytes_gt" | "bytes_gte" | "bytes_lt" | "bytes_lte" | "risk"

const actions = [
  ["read", "Reading files"],
  ["write", "Writing files"],
  ["edit", "Editing files"],
  ["bash", "Running commands"],
  ["webfetch", "Web requests"],
  ["websocket", "Live connections"],
] as const

const main: [Lists, string, string][] = [
  ["path", "Files", "*/.env, secrets/*"],
  ["cmd", "Commands", "git push *, npm publish*"],
  ["host", "Hosts", "*.example.com"],
]
const extra: [Lists, string, string][] = [
  ["pattern", "Anything matching", "*production*"],
  ["method", "Web methods", "POST, PUT"],
  ["flags", "Labels to add", "my_rule"],
]
const sizes: [Sizes, string][] = [
  ["bytes_gt", "Bytes over"],
  ["bytes_gte", "Bytes at least"],
  ["bytes_lt", "Bytes under"],
  ["bytes_lte", "Bytes at most"],
  ["risk", "Risk, 0 to 100"],
]

const split = (text: string, by: RegExp) =>
  text
    .split(by)
    .map((item) => item.trim())
    .filter(Boolean)

const name = (rule: Rule) => rule.description || rule.id?.replaceAll("-", " ") || "Rule without a name"

function describe(rule: Rule) {
  const who = rule.permission?.map((id) => actions.find((item) => item[0] === id)?.[1] ?? id).join(", ")
  const what = [rule.path, rule.cmd, rule.host, rule.pattern, rule.method].flatMap((item) => item ?? [])
  const bytes = sizes
    .filter((item) => item[0] !== "risk" && rule[item[0]] !== undefined)
    .map((item) => `${item[1].toLowerCase()} ${rule[item[0]]!.toLocaleString("en-US")}`)
  return [who ?? "Anything", [...what.slice(0, 3), ...bytes].join(", "), what.length > 3 ? `and ${what.length - 3} more` : ""].filter(Boolean).join(": ").replace(": and", " and")
}

export default function Rules() {
  const policy = useQuery(() => watchApi.policy())
  const all = useQuery(() => watchApi.effectivePolicy())
  const [edit, setEdit] = createSignal<{ rule?: Rule; at?: number }>()
  const [busy, setBusy] = createSignal(false)
  const cfg = (): WatchPolicy => policy.data()?.policy ?? { version: 2, rules: [] }

  const builtin = createMemo(() => {
    const own = new Set(cfg().rules.map((rule) => JSON.stringify(rule)))
    return (all.data()?.policy.rules ?? []).filter((rule) => !own.has(JSON.stringify(rule)))
  })

  const save = async (next: WatchPolicy, done: string) => {
    setBusy(true)
    const out = await act(watchApi.savePolicy(next), done)
    if (out) {
      policy.set(out)
      await all.load()
    }
    setBusy(false)
    return !!out
  }

  const swap = (at: number, rule?: Rule) => ({ ...cfg(), rules: cfg().rules.flatMap((item, i) => (i === at ? (rule ? [rule] : []) : [item])) })

  return (
    <>
      <Panel
        class="flush"
        title="Your rules"
        note="Checked from top to bottom, before the built-in ones. They apply to this project."
        side={
          <button class="btn main" disabled={!policy.data()} onClick={() => setEdit({})}>
            Add a rule
          </button>
        }
      >
        <Load of={policy} rows={3}>
          {() => (
            <Show when={cfg().rules.length > 0} fallback={<Empty title="No rules of your own">The built-in rules below already protect keys, browser passwords and cloud credentials.</Empty>}>
              <ul class="rows">
                <For each={cfg().rules}>
                  {(rule, i) => (
                    <li class="row" style={{ cursor: "default" }}>
                      <input
                        type="checkbox"
                        aria-label={`Use the rule ${name(rule)}`}
                        checked={rule.enabled !== false}
                        disabled={busy()}
                        onChange={(event) => {
                          const on = event.currentTarget.checked
                          const { enabled: _, ...rest } = rule
                          void save(swap(i(), on ? rest : { ...rest, enabled: false }), on ? "Rule turned on" : "Rule turned off")
                        }}
                      />
                      <span class="main">
                        <span>{name(rule)}</span>
                        <span class="sub">{describe(rule)}</span>
                      </span>
                      <span class="end">
                        <Verdict value={rule.decision} />
                        <button class="btn small" onClick={() => setEdit({ rule, at: i() })}>
                          Edit
                        </button>
                      </span>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          )}
        </Load>
      </Panel>

      <Show when={policy.data()}>
        <Private cfg={cfg()} busy={busy()} save={save} />
      </Show>

      <Panel class="flush" title="Built-in rules" note="Always on. A rule of your own that matches first wins.">
        <Load of={all} rows={3}>
          {() => (
            <ul class="rows">
              <For each={builtin()}>
                {(rule) => (
                  <li class="row" style={{ cursor: "default", "grid-template-columns": "minmax(0, 1fr) auto" }}>
                    <span class="main">
                      <span>{name(rule)}</span>
                      <span class="sub">{describe(rule)}</span>
                    </span>
                    <span class="end">
                      <Verdict value={rule.decision} />
                    </span>
                  </li>
                )}
              </For>
            </ul>
          )}
        </Load>
      </Panel>

      <Show when={policy.data()}>
        <Raw cfg={cfg()} busy={busy()} save={save} />
      </Show>

      <Show when={edit()}>
        {(item) => (
          <Editor
            rule={item().rule}
            busy={busy()}
            close={() => setEdit(undefined)}
            save={async (rule) => {
              const at = item().at
              const next = at === undefined ? { ...cfg(), rules: [...cfg().rules, rule] } : swap(at, rule)
              if (await save(next, "Rule saved")) setEdit(undefined)
            }}
            remove={async () => {
              if (await save(swap(item().at!), "Rule deleted")) setEdit(undefined)
            }}
          />
        )}
      </Show>
    </>
  )
}

function Private(props: { cfg: WatchPolicy; busy: boolean; save: (next: WatchPolicy, done: string) => Promise<boolean> }) {
  const lines = (list?: string[]) => list?.join("\n") ?? ""
  const now = () => props.cfg.confidential
  const [form, setForm] = createStore({
    paths: lines(now()?.paths),
    terms: lines(now()?.terms),
    trusted: lines(now()?.trusted),
    models: lines(now()?.models),
  })
  const on = () => !!(now()?.paths.length || now()?.terms.length)
  const list = (text: string) => split(text, /\n/)

  return (
    <Panel
      title="Confidential files and names"
      note={
        on()
          ? `Protecting ${plural(now()!.paths.length, "file or folder", "files and folders")} and ${plural(now()!.terms.length, "name")} from models you do not trust.`
          : "Off. List what a model outside this computer must never see, and CyxCode keeps it out of every request."
      }
    >
      <div class="form">
        <div class="grid">
          <label class="field">
            <span>Files and folders</span>
            <textarea rows="4" placeholder={"src/engine\ndocs/ideas"} value={form.paths} onInput={(event) => setForm("paths", event.currentTarget.value)} />
            <small>One per line, written as in .gitignore.</small>
          </label>
          <label class="field">
            <span>Names</span>
            <textarea rows="4" placeholder="Project Falcon" value={form.terms} onInput={(event) => setForm("terms", event.currentTarget.value)} />
            <small>One per line. Models see a placeholder instead.</small>
          </label>
        </div>
        <details>
          <summary>Which models</summary>
          <div class="grid">
            <label class="field">
              <span>Trusted with everything</span>
              <textarea rows="3" placeholder="local" value={form.trusted} onInput={(event) => setForm("trusted", event.currentTarget.value)} />
              <small>Empty means only models running on this computer.</small>
            </label>
            <label class="field">
              <span>Allowed in this project</span>
              <textarea rows="3" placeholder="anthropic/*" value={form.models} onInput={(event) => setForm("models", event.currentTarget.value)} />
              <small>Empty means any model.</small>
            </label>
          </div>
        </details>
        <div class="acts">
          <button
            class="btn"
            disabled={props.busy}
            onClick={() => {
              const trusted = list(form.trusted)
              const models = list(form.models)
              void props.save(
                {
                  ...props.cfg,
                  confidential: {
                    paths: list(form.paths),
                    terms: list(form.terms),
                    ...(trusted.length > 0 && { trusted }),
                    ...(models.length > 0 && { models }),
                  },
                },
                "Confidential list saved",
              )
            }}
          >
            Save confidential list
          </button>
        </div>
      </div>
    </Panel>
  )
}

function Raw(props: { cfg: WatchPolicy; busy: boolean; save: (next: WatchPolicy, done: string) => Promise<boolean> }) {
  const [text, setText] = createSignal<string>()
  return (
    <details>
      <summary>Edit all rules as JSON</summary>
      <div class="form">
        <textarea
          class="mono"
          rows="16"
          spellcheck={false}
          aria-label="Rules as JSON"
          value={text() ?? JSON.stringify(props.cfg, null, 2)}
          onInput={(event) => setText(event.currentTarget.value)}
        />
        <div class="acts">
          <button
            class="btn"
            disabled={props.busy || text() === undefined}
            onClick={async () => {
              const next = parse(text()!)
              if (next && (await props.save(next, "Rules saved"))) setText(undefined)
            }}
          >
            Save JSON
          </button>
          <button class="btn" disabled={text() === undefined} onClick={() => setText(undefined)}>
            Undo changes
          </button>
        </div>
      </div>
    </details>
  )
}

function parse(text: string) {
  try {
    return JSON.parse(text) as WatchPolicy
  } catch (err) {
    tell(`This is not valid JSON: ${err instanceof Error ? err.message : String(err)}`, true)
  }
}

function Editor(props: { rule?: Rule; busy: boolean; close: () => void; save: (rule: Rule) => void; remove: () => void }) {
  const start = props.rule
  const join = (key: Lists) => start?.[key]?.join(", ") ?? ""
  const [form, setForm] = createStore({
    description: start?.description ?? "",
    decision: start?.decision ?? ("require-approval" as Rule["decision"]),
    permission: start?.permission ?? ([] as string[]),
    path: join("path"),
    cmd: join("cmd"),
    host: join("host"),
    pattern: join("pattern"),
    method: join("method"),
    flags: join("flags"),
    bytes_gt: start?.bytes_gt?.toString() ?? "",
    bytes_gte: start?.bytes_gte?.toString() ?? "",
    bytes_lt: start?.bytes_lt?.toString() ?? "",
    bytes_lte: start?.bytes_lte?.toString() ?? "",
    risk: start?.risk?.toString() ?? "",
  })
  const advanced = [...extra.map((item) => item[0]), ...sizes.map((item) => item[0])].some((key) => start?.[key] !== undefined)

  const field = (key: Lists, title: string, hint: string) => (
    <label class="field">
      <span>{title}</span>
      <input value={form[key]} placeholder={hint} onInput={(event) => setForm(key, event.currentTarget.value)} />
    </label>
  )

  const submit = () => {
    const lists = [...main, ...extra].map((item) => item[0]).flatMap((key) => {
      const list = split(form[key], /,/)
      return list.length > 0 ? [[key, list] as const] : []
    })
    const values = sizes.flatMap(([key]) => (form[key].trim() && Number.isFinite(Number(form[key])) ? [[key, Number(form[key])] as const] : []))
    const matchers = form.permission.length + lists.filter((item) => item[0] !== "flags").length + values.filter((item) => item[0] !== "risk").length
    if (matchers === 0) {
      tell("Choose what the rule applies to first.", true)
      return
    }
    props.save({
      ...(start?.id && { id: start.id }),
      ...(start?.enabled === false && { enabled: false }),
      ...(form.description.trim() && { description: form.description.trim() }),
      ...(form.permission.length > 0 && { permission: [...form.permission] }),
      ...Object.fromEntries(lists),
      ...Object.fromEntries(values),
      decision: form.decision,
    })
  }

  return (
    <Drawer
      title={start ? "Edit rule" : "Add a rule"}
      close={props.close}
      foot={
        <>
          <button class="btn main" disabled={props.busy} onClick={submit}>
            Save rule
          </button>
          <Show when={start}>
            <Sure ask="Delete it for good?" go={props.remove} disabled={props.busy}>
              Delete rule
            </Sure>
          </Show>
        </>
      }
    >
      <div class="form">
        <label class="field">
          <span>Name</span>
          <input value={form.description} placeholder="Ask before publishing" onInput={(event) => setForm("description", event.currentTarget.value)} />
        </label>
        <label class="field">
          <span>What happens</span>
          <Pick
            label="What happens"
            value={form.decision}
            items={Object.entries(verdicts).map(([id, item]) => [id as Rule["decision"], item.label] as const)}
            pick={(value) => setForm("decision", value)}
          />
        </label>
        <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
          <legend style={{ "font-weight": 500, padding: 0 }}>Applies to</legend>
          <div class="pair" style={{ gap: "0 16px" }}>
            <For each={actions}>
              {([id, label]) => (
                <label class="tick">
                  <input
                    type="checkbox"
                    checked={form.permission.includes(id)}
                    onChange={(event) =>
                      setForm("permission", event.currentTarget.checked ? [...form.permission, id] : form.permission.filter((item) => item !== id))
                    }
                  />
                  {label}
                </label>
              )}
            </For>
          </div>
        </fieldset>
        <For each={main}>{(item) => field(...item)}</For>
        <small class="none">Separate several with commas. * stands for anything.</small>
        <details open={advanced}>
          <summary>More conditions</summary>
          <div class="form">
            <For each={extra}>{(item) => field(...item)}</For>
            <div class="pair">
              <For each={sizes}>
                {([key, label]) => (
                  <label class="field">
                    <span>{label}</span>
                    <input type="number" min="0" max={key === "risk" ? 100 : undefined} value={form[key]} onInput={(event) => setForm(key, event.currentTarget.value)} />
                  </label>
                )}
              </For>
            </div>
          </div>
        </details>
      </div>
    </Drawer>
  )
}
