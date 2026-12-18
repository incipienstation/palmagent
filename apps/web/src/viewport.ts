// Viewport-height fix for the installed (standalone) PWA.
//
// On iOS an installed PWA can, after a *reload*, resolve `100dvh`/`100vh` LARGER
// than the on-screen viewport for a beat. The app shell is an `h-dvh` flex column
// whose bottom controls can be pushed below the fold. Because index.css locks
// document scrolling, users cannot scroll those controls back into view.
//
// `window.innerHeight` reports the actual layout-viewport height, so we mirror it
// into `--app-height` and the shells use `var(--app-height, 100dvh)`: the JS value
// when present (correct on iOS), the `dvh` fallback before this runs / if JS is
// off. `interactive-widget=resizes-content` (index.html) shrinks innerHeight with
// the on-screen keyboard, so reading innerHeight keeps the keyboard-tracking
// behavior `dvh` gave us.

let raf = 0;
let width = 0;
let baseline = 0;
let keyboard = false;

// Android can resize both viewports. Safari can resize only the visual one.
// Track occlusion separately from focus so hardware keyboards keep the tabs.
function measureKeyboard(height: number) {
  const input = document.activeElement;
  if (Math.abs(window.innerWidth - width) > 1 || (window.visualViewport?.scale ?? 1) !== 1) {
    width = window.innerWidth;
    baseline = height;
    keyboard = false;
  } else {
    baseline = Math.max(baseline, height);
    const occluded = baseline - height;
    if (keyboard && occluded < 80) {
      keyboard = false;
      if (input instanceof HTMLElement && input.hasAttribute("data-blur-on-dismiss")) input.blur();
    } else if (occluded > 150 && input?.matches("textarea, input, [contenteditable=true]")) {
      keyboard = true;
    }
  }
  document.documentElement.toggleAttribute("data-keyboard-open", keyboard);
}

function apply() {
  // Safari keeps the layout viewport tall when the keyboard opens. Use the
  // visible height at normal zoom so the in-flow composer sits above it. Ignore
  // pinch zoom: shrinking/reflowing the app while magnifying is disruptive.
  const viewport = window.visualViewport;
  const height = viewport && viewport.scale === 1 ? Math.min(window.innerHeight, viewport.height) : window.innerHeight;
  document.documentElement.style.setProperty("--app-height", `${height}px`);
  if (window.matchMedia("(pointer: coarse)").matches) measureKeyboard(height);
  document.documentElement.style.setProperty("--visual-top", (viewport?.scale === 1 ? viewport.offsetTop : 0) + "px");
  const keyboardInset = viewport && viewport.scale === 1 ? Math.max(0, window.innerHeight - height - viewport.offsetTop) : 0;
  document.documentElement.style.setProperty("--keyboard-inset", `${keyboardInset}px`);
}

// iOS can report a stale innerHeight on the first tick after a reload/orientation
// change, settling by the next paint — so re-measure on the next frame too.
function schedule() {
  apply();
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(apply);
}

export function initViewportHeight(): void {
  schedule();
  window.addEventListener("resize", schedule);
  window.addEventListener("focusin", schedule);
  window.addEventListener("orientationchange", schedule);
  // bfcache restore (back/forward) re-shows the page without re-running modules.
  window.addEventListener("pageshow", schedule);
  window.visualViewport?.addEventListener("resize", schedule);
  window.visualViewport?.addEventListener("scroll", schedule);
}
