/** Opening splash and closing animation (UniOMR "Icon and Splash" recipe, sections 2.4 and 4). */
import { isTauri } from "./native";
import { t } from "./i18n";

const splashStart = performance.now();
const reduced = () =>
  document.documentElement.dataset.motion === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;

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

/** Play the close animation, then really close. It never blocks closing: any failure closes anyway. */
export async function playClose(saveAll: () => Promise<unknown> = async () => {}) {
  const bye = document.getElementById("bye");
  try {
    if (bye) {
      bye.querySelector(".msg")!.textContent = t("app.bye");
      bye.hidden = false;
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          document.body.classList.add("closing");
          bye.classList.add("show");
        }),
      );
    }
    await Promise.allSettled([saveAll(), new Promise((r) => setTimeout(r, reduced() ? 150 : 700))]);
  } catch {
    /* close anyway */
  }
}

/** Desktop: the ✕ button, Alt+F4 and the taskbar all go through onCloseRequested. */
let armed = false;
export async function setupCloseAnimation(saveAll?: () => Promise<unknown>) {
  if (!isTauri || armed) return;
  armed = true;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  const win = getCurrentWindow();
  let closing = false;
  await win.onCloseRequested(async (event) => {
    if (closing) return;
    event.preventDefault();
    closing = true;
    await playClose(saveAll);
    await win.destroy().catch(() => win.close());
  });
}
