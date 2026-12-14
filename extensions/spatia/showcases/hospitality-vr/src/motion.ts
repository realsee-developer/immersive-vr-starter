export function prefersReducedMotion() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches
}
export function transitionDuration(duration: number) {
  return prefersReducedMotion() ? 0 : duration
}
