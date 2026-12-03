/** Opening splash (UniOMR "Icon and Splash" recipe, section 2.4). The app closes instantly, with no close animation. */

const splashStart = performance.now();

/** Fade the splash out once the first screen is painted and fonts are ready, never before 1.5 s. */
export function hideSplash() {
  const el = document.getElementById("splash");
  if (!el || el.classList.contains("gone")) return;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const wait = Math.max(0, 1500 - (performance.now() - splashStart));
      const go = () => {
        el.classList.add("gone");
        setTimeout(() => el.remove(), 450);
      };
      setTimeout(() => (document.fonts?.ready ?? Promise.resolve()).then(go, go), wait);
    }),
  );
}
