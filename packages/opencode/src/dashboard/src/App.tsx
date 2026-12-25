import { createSignal, For, lazy, onCleanup, onMount, Show, Suspense, type ParentProps } from "solid-js"
import { A, Navigate, Route, Router, useLocation } from "@solidjs/router"
import { projectApi } from "./api/client"
import { sseClient } from "./api/sse"
import { Icon, Toasts, useQuery, type IconName } from "./ui"

const Overview = lazy(() => import("./pages/Overview"))
const Watch = lazy(() => import("./pages/Watch"))
const Notes = lazy(() => import("./pages/Notes"))
const Memory = lazy(() => import("./pages/Memory"))
const Graph = lazy(() => import("./pages/Graph"))
const Findings = lazy(() => import("./pages/Findings"))
const Scans = lazy(() => import("./pages/Scans"))
const Monitors = lazy(() => import("./pages/Monitors"))
const Usage = lazy(() => import("./pages/Usage"))
const Knowledge = lazy(() => import("./pages/areas").then((mod) => ({ default: mod.Knowledge })))
const Security = lazy(() => import("./pages/areas").then((mod) => ({ default: mod.Security })))

const areas: { href: string; label: string; icon: IconName; owns: string[] }[] = [
  { href: "/", label: "Overview", icon: "home", owns: [] },
  { href: "/watch", label: "Watch", icon: "watch", owns: ["/watch"] },
  { href: "/notes", label: "Knowledge", icon: "book", owns: ["/notes", "/memory", "/graph"] },
  { href: "/findings", label: "Security", icon: "shield", owns: ["/findings", "/scans", "/monitors"] },
  { href: "/usage", label: "Usage", icon: "gauge", owns: ["/usage"] },
]

function Shell(props: ParentProps) {
  const loc = useLocation()
  const [live, setLive] = createSignal(true)
  const path = useQuery(() => projectApi.path())
  const at = () => {
    const here = loc.pathname.replace(/^\/dashboard/, "")
    return Math.max(
      0,
      areas.findIndex((area) => area.owns.some((item) => here === item || here.startsWith(`${item}/`))),
    )
  }
  const folder = () => path.data()?.directory ?? ""

  onMount(() => {
    onCleanup(sseClient.onConnect(() => setLive(true)))
    onCleanup(sseClient.onDisconnect(() => setLive(false)))
    sseClient.connect()
  })
  onCleanup(() => sseClient.disconnect())

  return (
    <div class="shell">
      <a class="skip" href="#main">
        Skip to content
      </a>
      <aside>
        <A class="brand" href="/">
          <svg viewBox="0 0 32 32" aria-hidden="true">
            <path d="m7 8 8 8-8 8" />
            <path d="M17 25h10" />
          </svg>
          <span>CyxCode</span>
        </A>
        <nav aria-label="Main" style={{ "--at": at() }}>
          <i />
          <For each={areas}>
            {(area, i) => (
              <A href={area.href} end aria-current={at() === i() ? "page" : undefined}>
                <Icon name={area.icon} />
                <span>{area.label}</span>
              </A>
            )}
          </For>
        </nav>
        <div class="where">
          <Show when={folder()}>
            <span title={folder()}>{folder().split(/[\\/]/).filter(Boolean).at(-1)}</span>
          </Show>
          <small classList={{ live: live() }}>{live() ? "Connected" : "CyxCode is not running"}</small>
          <a href="/">Open the app</a>
        </div>
      </aside>
      <main id="main" tabindex="-1">
        <Suspense>{props.children}</Suspense>
      </main>
      <Toasts />
    </div>
  )
}

const go = (href: string) => () => <Navigate href={href} />

function Moved(props: { to: string }) {
  const loc = useLocation()
  return <Navigate href={`${props.to}${loc.search}`} />
}

export const App = () => (
  <Router base="/dashboard" root={Shell}>
    <Route path="/" component={Overview} />
    <Route path="/watch/:view?" component={Watch} />
    <Route component={Knowledge}>
      <Route path="/notes" component={Notes} />
      <Route path="/memory" component={Memory} />
      <Route path="/graph" component={Graph} />
    </Route>
    <Route component={Security}>
      <Route path="/findings/:id?" component={Findings} />
      <Route path="/scans/:id?" component={Scans} />
      <Route path="/monitors/:id?" component={Monitors} />
    </Route>
    <Route path="/usage" component={Usage} />
    {/* Addresses from before the pages were merged. */}
    <Route path="/security" component={go("/watch")} />
    <Route path="/wiki" component={() => <Moved to="/notes" />} />
    <Route path="/codegraph" component={go("/graph")} />
    <Route path="/tokens" component={go("/usage")} />
    <Route path="/reports" component={go("/findings")} />
    <Route path="/compliance/:framework?" component={go("/findings")} />
    <Route path="*" component={go("/")} />
  </Router>
)
