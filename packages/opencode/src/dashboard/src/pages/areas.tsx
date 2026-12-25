import { Suspense, type ParentProps } from "solid-js"
import { Head, Tabs } from "../ui"

export function Knowledge(props: ParentProps) {
  return (
    <div class="page">
      <Head title="Knowledge" lead="What CyxCode knows about this project and can bring into a chat." />
      <Tabs
        label="Knowledge"
        items={[
          { href: "/notes", label: "Notes and docs" },
          { href: "/memory", label: "Memory" },
          { href: "/graph", label: "Graph" },
        ]}
      />
      <Suspense>{props.children}</Suspense>
    </div>
  )
}

export function Security(props: ParentProps) {
  return (
    <div class="page">
      <Head title="Security" lead="Problems found in your projects, the scans that found them, and scans that repeat." />
      <Tabs
        label="Security"
        items={[
          { href: "/findings", label: "Findings" },
          { href: "/scans", label: "Scans" },
          { href: "/monitors", label: "Monitors" },
        ]}
      />
      <Suspense>{props.children}</Suspense>
    </div>
  )
}
