import { useEffect, useState } from "react";
import { Minus, Square, X } from "lucide-react";
import { cn } from "../../lib/cn";
import { useT } from "../../lib/i18n";
import { isTauri, windowCtl } from "../../lib/native";

/** Two overlapping squares — Windows' "restore down" glyph. */
function RestoreIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-[13px]" fill="none" stroke="currentColor" strokeWidth="1.5">
      <rect x="2" y="5" width="9" height="9" rx="1" />
      <path d="M5 5V3a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-2" />
    </svg>
  );
}

export function WindowButtons({ height = 56 }: { height?: number }) {
  const t = useT();
  const [max, setMax] = useState(false);
  useEffect(() => {
    if (!isTauri) return;
    let un: (() => void) | undefined;
    const sync = () => windowCtl.isMaximized().then(setMax);
    sync();
    windowCtl.onResized(sync).then((u) => (un = u));
    return () => un?.();
  }, []);
  // Shown in the desktop app (and in dev so the layout can be previewed in a browser).
  if (!isTauri && !import.meta.env.DEV) return null;
  const base = "u-press grid w-[46px] place-items-center text-sidebar-fg transition-colors duration-150 hover:bg-white/10 hover:text-sidebar-strong";
  return (
    // Sits at the start edge of the bar (the right in Arabic, the left in English); close stays outermost.
    <div className="flex shrink-0 items-stretch self-stretch" style={{ height }}>
      <button type="button" title={t("win.close")} aria-label={t("win.close")} className={cn(base, "hover:bg-[#c42b1c] hover:text-white")} onClick={() => windowCtl.close()}>
        <X className="size-4" strokeWidth={1.5} />
      </button>
      <button type="button" title={max ? t("win.restore") : t("win.maximize")} aria-label={max ? t("win.restore") : t("win.maximize")} className={base} onClick={() => windowCtl.toggleMaximize()}>
        {max ? <RestoreIcon /> : <Square className="size-[13px]" strokeWidth={1.5} />}
      </button>
      <button type="button" title={t("win.minimize")} aria-label={t("win.minimize")} className={base} onClick={() => windowCtl.minimize()}>
        <Minus className="size-4" strokeWidth={1.5} />
      </button>
      <span className="my-auto ms-1 h-5 w-px bg-white/10" />
    </div>
  );
}
