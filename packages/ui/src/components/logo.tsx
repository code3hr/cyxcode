import { ComponentProps } from "solid-js"

// The logo of the terminal, drawn as shapes: as text, its look depends on the fonts of the browser.
const cyx = [
  " ██████╗██╗   ██╗██╗  ██╗",
  "██╔════╝╚██╗ ██╔╝╚██╗██╔╝",
  "██║      ╚████╔╝  ╚███╔╝ ",
  "██║       ╚██╔╝   ██╔██╗ ",
  "╚██████╗   ██║   ██╔╝ ██╗",
  " ╚═════╝   ╚═╝   ╚═╝  ╚═╝",
]

const code = [
  " ██████╗ ██████╗ ██████╗ ███████╗",
  "██╔════╝██╔═══██╗██╔══██╗██╔════╝",
  "██║     ██║   ██║██║  ██║█████╗  ",
  "██║     ██║   ██║██║  ██║██╔══╝  ",
  "╚██████╗╚██████╔╝██████╔╝███████╗",
  " ╚═════╝ ╚═════╝ ╚═════╝ ╚══════╝",
]

// One character is 3 wide and 5 high, and its lines meet in the middle.
const lines: Record<string, string> = {
  "═": "m0 2.5h3",
  "║": "m1.5 0v5",
  "╔": "m3 2.5h-1.5v2.5",
  "╗": "m0 2.5h1.5v2.5",
  "╚": "m1.5 0v2.5h1.5",
  "╝": "m1.5 0v2.5h-1.5",
}

function draw(rows: string[], left = 0) {
  return {
    fill: rows
      .flatMap((row, y) =>
        [...row.matchAll(/█+/g)].map((run) => {
          const width = run[0].length * 3
          return `M${left + run.index * 3} ${y * 5}h${width}v5h-${width}z`
        }),
      )
      .join(""),
    line: rows
      .flatMap((row, y) => [...row].map((char, x) => (lines[char] ? `M${left + x * 3} ${y * 5}${lines[char]}` : "")))
      .join(""),
  }
}

const mark = draw(cyx.map((row) => row.slice(0, 8)))
const first = draw(cyx)
const second = draw(code, 78)

export const Mark = (props: { class?: string }) => {
  return (
    <svg
      data-component="logo-mark"
      classList={{ [props.class ?? ""]: !!props.class }}
      viewBox="0 0 24 30"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path d={mark.line} stroke="var(--icon-weak-base)" />
      <path d={mark.fill} fill="var(--icon-strong-base)" />
    </svg>
  )
}

export const Splash = (props: Pick<ComponentProps<"svg">, "ref" | "class">) => {
  return (
    <svg
      ref={props.ref}
      data-component="logo-splash"
      classList={{ [props.class ?? ""]: !!props.class }}
      viewBox="0 0 24 30"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path d={mark.line} stroke="var(--icon-base)" />
      <path d={mark.fill} fill="var(--icon-strong-base)" />
    </svg>
  )
}

export const Logo = (props: { class?: string }) => {
  return (
    <svg
      data-component="logo"
      classList={{ [props.class ?? ""]: !!props.class }}
      viewBox="0 0 177 30"
      fill="none"
      role="img"
      aria-label="CyxCode"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path d={first.line} stroke="var(--icon-base)" stroke-width="0.7" />
      <path d={second.line} stroke="var(--icon-base)" stroke-width="0.7" />
      <path d={first.fill} fill="var(--text-weak)" />
      <path d={second.fill} fill="var(--text-strong)" />
    </svg>
  )
}
