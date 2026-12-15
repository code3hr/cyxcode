/** Host name used for matching: no port, IPv6 brackets, or trailing dot. */
export function hostname(url: string) {
  return new URL(url).hostname.toLowerCase().replace(/^\[|\]$|\.$/g, "")
}
