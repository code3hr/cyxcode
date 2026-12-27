// The logo of the terminal, drawn as shapes: as text, its look depends on the fonts of the browser.
// The web version has the same drawing in packages/ui/src/components/logo.tsx.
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

export const logo = { left: draw(cyx), right: draw(code, 78) }
