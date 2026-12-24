/**
 * Bundled Community Pattern Packs
 *
 * These are the built-in community packs that ship with CyxCode.
 * They are auto-installed to ~/.cyxcode/community/ on first use.
 *
 * They are imported, not read from disk, so that compiled releases contain them.
 */

import bun from "./bun.json"
import rust from "./rust.json"
import go from "./go.json"
import ruby from "./ruby.json"

export const builtinPacks = { bun, rust, go, ruby }

/** Hashes of packs from earlier releases. An installed copy that still equals one was never edited. */
export const shipped = new Set([
  "911ef858a24123cc41d84f8016aaff446eb7cef6f2fe51249dd122ba5c7e228f", // bun 1.0.0
  "af6f2813a51b17df91a4acb5f162be655a4518c073ba483981b01900e0c5096d", // rust 1.0.0
  "31e6f8ef055ab94da241f7ec6ca9904edc044f912ec3f3a480bc982c0388b10f", // go 1.0.0
  "1766d8f0d3b8185460ca60c1740b6ea66d9b64358a342b23bf9be8dc34df10c6", // ruby 1.0.0
])
