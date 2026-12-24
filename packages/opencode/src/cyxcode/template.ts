export namespace Template {
  /** Values a command may contain: no spaces, shell syntax, or leading dash that reads as a flag. */
  const safe = /^[\w@%+=:,.\/\\~^][\w@%+=:,.\/\\~^-]*$/

  /** Expand numbered captures once, preserving missing captures and literal dollar signs. */
  export function render(template: string, captures: readonly (string | undefined)[]): string {
    return template.replace(/\$([1-9]\d*)/g, (match, index: string) => captures[Number(index) - 1] ?? match)
  }

  /**
   * Expand a command that somebody may run. Captures come from command output, which can hold
   * anything, so a missing or unsafe one becomes a blank to fill in instead of runnable text.
   */
  export function command(template: string, captures: readonly (string | undefined)[]) {
    const text = template.replace(/\$([1-9]\d*)/g, (_, index: string) => {
      const value = captures[Number(index) - 1]
      return value && safe.test(value) ? value : "<value>"
    })
    return { text, complete: !/<[\w.-]+>/.test(text) }
  }
}
