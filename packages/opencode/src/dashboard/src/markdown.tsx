import { For, type JSX } from "solid-js"

/** Builds elements, never HTML text, so a note cannot run code in the dashboard. */
export function Markdown(props: { text: string }) {
  return <div class="md">{blocks(props.text)}</div>
}

function inline(text: string): JSX.Element {
  const rule = /(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)|\*\*([^*]+)\*\*|(?<![\w*])\*([^*\s][^*]*)\*(?![\w*])|!?\[([^\]]*)\]\(([^)\s]+)[^)]*\)|\[\[([^\]]+)\]\]/g
  const out: JSX.Element[] = []
  let at = 0
  for (const hit of text.matchAll(rule)) {
    out.push(text.slice(at, hit.index))
    at = hit.index + hit[0].length
    if (hit[2]) out.push(<code>{hit[2]}</code>)
    if (hit[3]) out.push(<strong>{inline(hit[3])}</strong>)
    if (hit[4]) out.push(<em>{inline(hit[4])}</em>)
    if (hit[6])
      out.push(
        /^https?:\/\//.test(hit[6]) ? (
          <a href={hit[6]} target="_blank" rel="noreferrer">
            {hit[5] || hit[6]}
          </a>
        ) : (
          <span title={hit[6]}>{hit[5]}</span>
        ),
      )
    if (hit[7]) out.push(<strong>{hit[7]}</strong>)
  }
  out.push(text.slice(at))
  return out
}

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split(/(?<!\\)\|/)
    .map((item) => item.trim())

const bullet = /^\s*(?:[-*+]|\d+[.)])\s+/

function blocks(raw: string) {
  const lines = raw.replaceAll("\r\n", "\n").replace(/^---\n[\s\S]*?\n---\n/, "").replace(/<!--[\s\S]*?-->/g, "").split("\n")
  const out: JSX.Element[] = []
  let i = 0
  const take = (test: (line: string) => boolean) => {
    const from = i
    while (i < lines.length && test(lines[i]!)) i++
    return lines.slice(from, i)
  }

  while (i < lines.length) {
    const line = lines[i]!
    if (!line.trim()) {
      i++
      continue
    }
    const fence = line.match(/^\s*(```+|~~~+)/)?.[1]
    if (fence) {
      i++
      const code = take((item) => !item.trim().startsWith(fence))
      i++
      out.push(
        <pre>
          <code>{code.join("\n")}</code>
        </pre>,
      )
      continue
    }
    const head = line.match(/^(#{1,6})\s+(.+?)\s*#*$/)
    if (head) {
      i++
      out.push(head[1]!.length < 3 ? <h3>{inline(head[2]!)}</h3> : head[1]!.length === 3 ? <h4>{inline(head[2]!)}</h4> : <h5>{inline(head[2]!)}</h5>)
      continue
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      i++
      continue
    }
    if (line.includes("|") && /^[\s|:-]+$/.test(lines[i + 1] ?? "") && (lines[i + 1] ?? "").includes("-")) {
      const rows = take((item) => item.includes("|")).map(cells)
      out.push(
        <div class="wide">
          <table>
            <thead>
              <tr>
                <For each={rows[0]}>{(cell) => <th>{inline(cell)}</th>}</For>
              </tr>
            </thead>
            <tbody>
              <For each={rows.slice(2)}>
                {(row) => (
                  <tr>
                    <For each={row}>{(cell) => <td>{inline(cell)}</td>}</For>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
        </div>,
      )
      continue
    }
    if (line.startsWith(">")) {
      const text = take((item) => item.startsWith(">")).map((item) => item.replace(/^>\s?/, ""))
      out.push(<blockquote>{inline(text.join(" "))}</blockquote>)
      continue
    }
    if (bullet.test(line)) {
      const text = take((item) => bullet.test(item) || /^\s{2,}\S/.test(item))
      const items = text.reduce<string[]>((list, item) => {
        if (bullet.test(item)) return [...list, item.replace(bullet, "")]
        return [...list.slice(0, -1), `${list.at(-1) ?? ""} ${item.trim()}`]
      }, [])
      const list = <For each={items}>{(item) => <li>{inline(item)}</li>}</For>
      out.push(/^\s*\d/.test(line) ? <ol>{list}</ol> : <ul>{list}</ul>)
      continue
    }
    i++
    const rest = take((item) => !!item.trim() && !bullet.test(item) && !/^(#{1,6}\s|>|\s*```|\s*~~~)/.test(item) && !item.includes("|"))
    out.push(<p>{inline([line, ...rest].join(" "))}</p>)
  }
  return out
}
