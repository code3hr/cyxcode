/**
 * Pictures marked `data-drift="left"` or `"right"` glide in from that side and turn to face the
 * reader as the page scrolls, and go back again on the way up.
 */
const items = [...document.querySelectorAll<HTMLElement>("[data-drift]")]
if (items.length && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  let waiting = false
  const move = () => {
    waiting = false
    const wide = innerWidth > 800
    items.forEach((item) => {
      // The row stays still, so it can be measured while its picture moves.
      const row = item.parentElement!.getBoundingClientRect()
      if (row.top > innerHeight * 1.5 || row.bottom < innerHeight * -0.5) return
      const place = wide ? row.top + row.height / 2 : row.top + item.offsetTop - item.parentElement!.offsetTop + item.offsetHeight / 2
      const off = Math.max(-1, Math.min(1, (place / innerHeight - 0.5) / 0.65))
      const left = Math.max(0, (off - 0.12) / 0.88)
      const side = item.dataset.drift === "left" ? -1 : 1
      item.style.transform = `perspective(1500px) translate3d(${(side * left * (wide ? 15 : 9)).toFixed(2)}vw, ${(off * (wide ? 46 : 16)).toFixed(1)}px, 0) rotateY(${(-side * left * 24).toFixed(2)}deg) rotateZ(${(side * left * 3).toFixed(2)}deg)`
    })
  }
  const ask = () => {
    if (waiting) return
    waiting = true
    requestAnimationFrame(move)
  }
  addEventListener("scroll", ask, { passive: true })
  addEventListener("resize", ask)
  move()
}
