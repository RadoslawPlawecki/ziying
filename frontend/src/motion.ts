/* Motion helpers: every animation is skipped when the system asks for reduced motion. */

export const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
