// Single source of truth for links. The documentation lives on this site (src/content/docs);
// `docs` and `doc` are the deeper pages in the repository, for "More on GitHub".
const base = import.meta.env.BASE_URL.replace(/\/$/, "")

export const docs = "https://github.com/code3hr/cyxcode/tree/dev/docs"
export const repo = "https://github.com/code3hr/cyxcode"
export const releases = "https://github.com/code3hr/cyxcode/releases"
export const sponsor = "https://github.com/sponsors/CYXWIZ-Lab"
export const opencode = "https://opencode.ai"
export const opencodeDocs = "https://opencode.ai/docs/"
export const doc = (path: string) => `${docs}/${path}`
export const route = (path = "/") => (path === "/" ? `${base}/` : `${base}${path}`)
export const install = "curl -fsSL https://raw.githubusercontent.com/code3hr/cyxcode/HEAD/install | bash"
