import { useMemo, useState, type ReactNode } from "react";
import { queueOcr, unreadAttachments, useOcr } from "../lib/ocr";
import {
  ArrowDownCircle, Database, Download, Eraser, ExternalLink, Info, Keyboard, Languages, Monitor, Moon, Navigation, Palette, RefreshCw, RotateCcw, Sparkles, Sun, Upload, CheckCircle2, AlertTriangle, ChevronDown,
  FolderOpen, ScanText,
} from "lucide-react";
import { cn } from "../lib/cn";
import { fmtDate, useT, type TKey } from "../lib/i18n";
import { APP_VERSION, REPO, invoke, isTauri, openUrl, pickFiles } from "../lib/native";
import {
  NAV_GROUPS, UNHIDEABLE, ZOOM_STEPS, defaultNav, usePrefs, type Accent, type Backdrop, type Density, type Motion, type NavPos, type NavSize, type NavTone, type Theme,
} from "../lib/prefs";
import { useData } from "../lib/store";
import { confirmDialog, toast, useOverlay } from "../lib/ui";
import { exportBackup, importBackup } from "../lib/io";
import { createDemo } from "../lib/demo";
import { useUpdates } from "../lib/updates";
import { Button } from "../components/ui/button";
import { Card, CardBody, CardHeader, Page, PageHeader } from "../components/ui/card";
import { Segmented, Switch, Checkbox } from "../components/ui/toggles";
import { Badge } from "../components/ui/badge";
import { moveNav } from "../components/shell/shell";
import { PAGE_ICON, PAGE_LABEL } from "../components/shell/nav-model";

function Row({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2 border-b border-border py-4 first:pt-0 last:border-b-0 last:pb-0 md:flex-row md:items-center md:justify-between md:gap-6">
      <div className="min-w-0">
        <div className="text-[13.5px] font-medium">{label}</div>
        {hint && <div className="mt-0.5 text-[12px] text-muted">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

const ACCENTS: { v: Accent; c: string }[] = [
  { v: "green", c: "#2e7d57" },
  { v: "blue", c: "#2b5fb3" },
  { v: "orange", c: "#c25e10" },
  { v: "graphite", c: "#4a5363" },
];

/** Little pictures of the four bar positions. */
function PosPreview({ pos }: { pos: NavPos }) {
  const rtl = document.documentElement.dir === "rtl";
  const side = pos === "start" ? (rtl ? "right" : "left") : pos === "end" ? (rtl ? "left" : "right") : null;
  return (
    <span className="relative block h-9 w-14 overflow-hidden rounded-[5px] border border-border-strong bg-bg">
      {pos === "top" && <span className="absolute inset-x-0 top-0 h-2 bg-sidebar" />}
      {pos === "bottom" && <span className="absolute bottom-1 left-1/2 h-1.5 w-8 -translate-x-1/2 rounded-full bg-sidebar" />}
      {side && <span className="absolute inset-y-0 w-3 bg-sidebar" style={{ [side]: 0 }} />}
    </span>
  );
}

/** Text recognition: automatic reading and catching up on older attachments. */
function OcrCard() {
  const t = useT();
  const auto = usePrefs((s) => s.autoOcr);
  const set = usePrefs((s) => s.set);
  const docs = useData((s) => s.docs);
  const busy = useOcr((s) => Object.keys(s.running).length + s.queued.length);
  // Recount whenever documents change (text arrives in the background).
  const unread = useMemo(() => unreadAttachments().length, [docs]);
  return (
    <Card>
      <CardHeader title={t("ocr.section")} icon={<ScanText />} />
      <CardBody>
        <Row label={t("ocr.auto")} hint={t("ocr.autoHint")}>
          <Switch checked={auto} onChange={(v) => set("autoOcr", v)} aria-label={t("ocr.auto")} />
        </Row>
        <div className="flex flex-wrap items-center gap-3 pt-4">
          <Button
            disabled={!unread || busy > 0}
            loading={busy > 0}
            onClick={() => { const items = unreadAttachments(); queueOcr(items); toast.info(t("ocr.started", { n: items.length })); }}
          >
            <ScanText />{unread ? t("ocr.readAll", { n: unread }) : t("ocr.allDone")}
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}

export function SettingsPage() {
  const t = useT();
  const p = usePrefs();
  const dock = p.nav.position === "bottom";
  const set = p.set;
  const wipe = useData((s) => s.wipe);
  const setOverlay = useOverlay((s) => s.set);

  const pos: { v: NavPos; label: TKey }[] = [
    { v: "top", label: "pos.top" },
    { v: "start", label: p.lang === "ar" ? "pos.start" : "pos.startEn" },
    { v: "end", label: p.lang === "ar" ? "pos.end" : "pos.endEn" },
    { v: "bottom", label: "pos.bottom" },
  ];

  const doImport = async () => {
    const [f] = await pickFiles(".json,application/json", false);
    if (!f) return;
    const ok = await confirmDialog({ title: t("settings.importConfirm"), body: t("settings.importConfirmBody"), confirmLabel: t("settings.importBackup"), danger: true });
    if (ok) await importBackup(f);
  };
  const doWipe = async () => {
    const ok = await confirmDialog({ title: t("settings.wipeConfirm"), body: t("settings.wipeConfirmBody"), confirmLabel: t("settings.wipe"), danger: true, typeToConfirm: t("settings.wipeWord") });
    if (ok) { await wipe(); toast.success(t("settings.wiped")); }
  };

  return (
    <Page dockPad={dock}>
      <PageHeader title={t("page.settings")} subtitle={t("sub.settings")} />
      <div className="u-stagger grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title={t("settings.appearance")} icon={<Palette />} />
          <CardBody>
            <Row label={t("settings.theme")}>
              <Segmented<Theme> value={p.theme} onChange={(v) => set("theme", v)} options={[{ value: "light", label: t("settings.light"), icon: <Sun /> }, { value: "dark", label: t("settings.dark"), icon: <Moon /> }, { value: "system", label: t("settings.system"), icon: <Monitor /> }]} />
            </Row>
            <Row label={t("settings.accent")}>
              <div role="radiogroup" className="flex gap-2">
                {ACCENTS.map((a) => (
                  <button key={a.v} type="button" role="radio" aria-checked={p.accent === a.v} title={t(`accent.${a.v}`)} aria-label={t(`accent.${a.v}`)} onClick={() => set("accent", a.v)}
                    className={cn("u-press grid size-8 place-items-center rounded-full outline-none ring-offset-2 ring-offset-surface transition-shadow focus-visible:ring-2 focus-visible:ring-ring", p.accent === a.v && "ring-2")}
                    style={{ background: a.c, ["--tw-ring-color" as string]: a.c }}
                  >
                    {p.accent === a.v && <CheckCircle2 className="u-pop size-4 text-white" />}
                  </button>
                ))}
              </div>
            </Row>
            <Row label={t("settings.navTone")}>
              <Segmented<NavTone> value={p.navTone} onChange={(v) => set("navTone", v)} options={[{ value: "dark", label: t("settings.navDark") }, { value: "light", label: t("settings.navLight") }, { value: "accent", label: t("settings.navAccent") }]} />
            </Row>
            <Row label={t("settings.backdrop")}>
              <Segmented<Backdrop> value={p.backdrop} onChange={(v) => set("backdrop", v)} options={(["none", "paper", "dots", "gradient"] as const).map((v) => ({ value: v, label: t(`backdrop.${v}`) }))} />
            </Row>
            <Row label={t("settings.density")}>
              <Segmented<Density> value={p.density} onChange={(v) => set("density", v)} options={(["comfortable", "medium", "compact"] as const).map((v) => ({ value: v, label: t(`density.${v}`) }))} />
            </Row>
            <Row label={t("settings.textSize")} hint="Ctrl + / Ctrl − / Ctrl 0">
              <div className="flex items-center gap-1 rounded-lg border border-border bg-surface-2 p-0.5" dir="ltr">
                {ZOOM_STEPS.map((z) => (
                  <button key={z} type="button" onClick={() => set("zoom", z)} className={cn("u-press tabular h-7 rounded-md px-2 text-[12px] font-medium", p.zoom === z ? "bg-surface text-fg shadow-[0_0_0_1px_var(--border)]" : "text-muted hover:text-fg")}>
                    {z}%
                  </button>
                ))}
              </div>
            </Row>
            <Row label={t("settings.motion")}>
              <Segmented<Motion> value={p.motion} onChange={(v) => set("motion", v)} options={[{ value: "system", label: t("motion.system") }, { value: "reduce", label: t("motion.reduce") }]} />
            </Row>
            <Row label={<span className="flex items-center gap-2"><Languages className="size-4 text-muted" />{t("settings.language")}</span>}>
              <Segmented<"ar" | "en"> value={p.lang} onChange={(v) => set("lang", v)} options={[{ value: "ar", label: t("lang.ar") }, { value: "en", label: t("lang.en") }]} />
            </Row>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t("settings.navigation")} icon={<Navigation />} />
          <CardBody>
            <Row label={t("settings.navPosition")}>
              <div role="radiogroup" className="flex gap-2">
                {pos.map((o) => (
                  <button key={o.v} type="button" role="radio" aria-checked={p.nav.position === o.v} onClick={() => moveNav({ position: o.v, size: o.v === "bottom" && p.nav.size === "auto" ? "full" : p.nav.size })}
                    className={cn("u-press flex flex-col items-center gap-1.5 rounded-lg border p-2 text-[11.5px] transition-colors", p.nav.position === o.v ? "border-accent bg-accent-soft text-accent-strong" : "border-border hover:bg-surface-2")}
                  >
                    <PosPreview pos={o.v} />
                    {t(o.label)}
                  </button>
                ))}
              </div>
            </Row>
            <Row label={t("settings.navSize")}>
              <Segmented<NavSize> value={p.nav.size} onChange={(v) => moveNav({ size: v })} options={(["full", "mini", "auto"] as const).map((v) => ({ value: v, label: t(`size.${v}`) }))} />
            </Row>
            <Row label={t("settings.pinLast")}>
              <Switch checked={p.nav.pinLast} onChange={(v) => p.setNav({ pinLast: v })} aria-label={t("settings.pinLast")} />
            </Row>
            <div className="border-b border-border py-4">
              <div className="text-[13.5px] font-medium">{t("settings.hiddenPages")}</div>
              <div className="mb-3 text-[12px] text-muted">{t("settings.hiddenPagesHint")}</div>
              <div className="grid gap-2 sm:grid-cols-2">
                {NAV_GROUPS.flatMap((g) => g.pages).map((pg) => {
                  const I = PAGE_ICON[pg];
                  return (
                    <Checkbox
                      key={pg}
                      checked={!p.nav.hidden.includes(pg)}
                      disabled={UNHIDEABLE.includes(pg)}
                      onChange={(v) => p.setNav({ hidden: v ? p.nav.hidden.filter((x) => x !== pg) : [...p.nav.hidden, pg] })}
                      label={<span className="flex items-center gap-2"><I className="size-4 text-muted" />{t(PAGE_LABEL(pg))}</span>}
                    />
                  );
                })}
              </div>
            </div>
            <div className="flex flex-wrap gap-2 pt-4">
              <Button onClick={() => { const d = defaultNav(); p.setNav({ order: d.order, hidden: [] }); toast.success(t("common.saved")); }}><RotateCcw />{t("settings.resetNav")}</Button>
              <Button variant="ghost" onClick={() => setOverlay({ arrange: true })}>{t("nav.arrange")}</Button>
            </div>
          </CardBody>
        </Card>

        <OcrCard />

        <Card>
          <CardHeader title={t("settings.data")} icon={<Database />} />
          <CardBody>
            <Row label={t("settings.backup")} hint={t("settings.backupHint")}>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => exportBackup()}><Download />{t("settings.exportBackup")}</Button>
                <Button onClick={doImport}><Upload />{t("settings.importBackup")}</Button>
              </div>
            </Row>
            <Row label={t("settings.demo")} hint={t("settings.demoHint")}>
              <Button variant="subtle" onClick={() => createDemo()}><Sparkles />{t("settings.demoCreate")}</Button>
            </Row>
            <Row label={t("settings.wipe")} hint={t("settings.wipeHint")}>
              <Button variant="danger" onClick={doWipe}><Eraser />{t("settings.wipe")}</Button>
            </Row>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t("settings.about")} icon={<Info />} />
          <CardBody>
            <div className="mb-4 flex items-center gap-4">
              <img src="/app-mark.svg" alt="" className="size-14" />
              <div>
                <div className="font-display text-[18px] font-bold">UniArchive</div>
                <div className="text-[12.5px] text-muted">{t("app.tagline")}</div>
                <div className="tabular text-[12px] text-muted" dir="ltr" style={{ textAlign: "start" }}>v{APP_VERSION}</div>
              </div>
            </div>
            <Row label={t("settings.autoUpdate")}>
              <Switch checked={p.autoUpdate} onChange={(v) => set("autoUpdate", v)} aria-label={t("settings.autoUpdate")} />
            </Row>
            <Row label={t("settings.shortcuts")}>
              <Button onClick={() => setOverlay({ shortcuts: true })}><Keyboard />{t("settings.shortcuts")} <kbd>?</kbd></Button>
            </Row>
          </CardBody>
        </Card>
      </div>
    </Page>
  );
}

/* ───────────── Updates ───────────── */
export function UpdatesPage() {
  const t = useT();
  const lang = usePrefs((s) => s.lang);
  const dock = usePrefs((s) => s.nav.position === "bottom");
  const u = useUpdates();
  const [showDetail, setShowDetail] = useState(false);
  const latest = u.releases[0];
  const pct = u.download && u.download.total ? Math.round((u.download.received / u.download.total) * 100) : 0;

  return (
    <Page dockPad={dock}>
      <PageHeader
        title={t("page.updates")}
        subtitle={t("sub.updates")}
        actions={
          <>
            <Button onClick={() => openUrl(`https://github.com/${REPO}/releases`)}><ExternalLink />{t("upd.openReleases")}</Button>
            <Button variant="primary" loading={u.checking} onClick={() => u.check(true)}>{!u.checking && <RefreshCw />}{u.checking ? t("upd.checking") : t("upd.check")}</Button>
          </>
        }
      />
      <div className="u-stagger grid gap-6 xl:grid-cols-[400px_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <Card>
            <CardBody className="flex items-center gap-4">
              <span className={cn("grid size-12 place-items-center rounded-xl", u.available ? "bg-accent-soft text-accent" : "bg-success-soft text-success")}>
                {u.available ? <ArrowDownCircle className="u-pop size-6" /> : <CheckCircle2 className="u-pop size-6" />}
              </span>
              <div className="min-w-0">
                <div className="text-[12px] text-muted">{t("upd.current")}</div>
                <div className="tabular text-[22px] font-bold" dir="ltr" style={{ textAlign: "start" }}>v{APP_VERSION}</div>
                <div className="text-[12.5px]">{u.available ? t("upd.available", { v: u.available }) : u.lastChecked ? t("upd.upToDate") : "—"}</div>
                {u.lastChecked && <div className="text-[11.5px] text-muted">{t("upd.lastChecked", { t: fmtDate(u.lastChecked, lang, { dateStyle: "medium", timeStyle: "short" }) })}</div>}
              </div>
            </CardBody>
            {u.available && latest?.installer && (
              <div className="border-t border-border p-5">
                {!isTauri ? (
                  <p className="text-[12.5px] text-muted">{t("upd.desktopOnly")}</p>
                ) : !u.download ? (
                  <Button variant="primary" className="w-full" onClick={() => u.downloadLatest()}><Download />{t("upd.download")} v{latest.version}</Button>
                ) : u.download.phase === "ready" ? (
                  <Button variant="primary" className={cn("w-full", !u.installing && "u-pulse")} loading={u.installing} onClick={() => u.install()}>{!u.installing && <RefreshCw />}{u.installing ? t("upd.installing") : t("upd.install")}</Button>
                ) : (
                  <div>
                    <div className="mb-1.5 flex justify-between text-[12px]">
                      <span>{u.download.phase === "verifying" ? t("upd.verifying") : t("upd.downloading")}</span>
                      <span className="tabular text-muted" dir="ltr">{(u.download.received / 1048576).toFixed(1)} / {(u.download.total / 1048576).toFixed(1)} MB</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-surface-2">
                      <div className={cn("h-full rounded-full bg-accent transition-[width] duration-300", u.download.phase === "verifying" && "animate-pulse")} style={{ width: `${u.download.phase === "verifying" ? 100 : pct}%` }} />
                    </div>
                  </div>
                )}
              </div>
            )}
          </Card>
          {u.error && (
            <Card className="u-pop border-danger/30">
              <CardBody className="flex gap-3">
                <AlertTriangle className="size-5 shrink-0 text-danger" />
                <div className="min-w-0 flex-1">
                  <div className="text-[13.5px] font-medium text-danger">{t(`upd.err.${u.error.code}`)}</div>
                  <button type="button" onClick={() => setShowDetail((s) => !s)} className="mt-1 flex items-center gap-1 text-[12px] text-muted hover:text-fg">
                    <ChevronDown className={cn("size-3.5 transition-transform", showDetail && "rotate-180")} />
                    {t("common.details")}
                  </button>
                  {showDetail && <pre className="mt-2 max-h-40 overflow-auto rounded-md bg-surface-2 p-2 text-[11px] whitespace-pre-wrap" dir="ltr">{u.error.detail}</pre>}
                  {(u.error.code === "install" || u.error.code === "installCancelled") && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button size="sm" variant="primary" onClick={() => u.install()}><RefreshCw />{t("upd.retryInstall")}</Button>
                      <Button size="sm" onClick={async () => {
                        const dir = await invoke<string>("updates_folder");
                        const m = await import("@tauri-apps/plugin-opener");
                        await m.revealItemInDir(dir);
                      }}><FolderOpen />{t("upd.openInstaller")}</Button>
                    </div>
                  )}
                </div>
              </CardBody>
            </Card>
          )}
        </div>
        <Card>
          <CardHeader title={t("upd.releases")} />
          {u.checking && !u.releases.length ? (
            <div className="flex flex-col gap-3 p-5">{[0, 1, 2].map((i) => <div key={i} className="u-skel h-20" />)}</div>
          ) : u.releases.length === 0 ? (
            <p className="p-8 text-center text-[13px] text-muted">{u.lastChecked ? t("upd.noReleases") : t("upd.check")}</p>
          ) : (
            <ul className="u-stagger divide-y divide-border">
              {u.releases.map((r, i) => (
                <li key={r.version} className="p-5">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span className="tabular text-[15px] font-semibold" dir="ltr">v{r.version}</span>
                    {i === 0 && <Badge tone="accent">{t("upd.latest")}</Badge>}
                    {r.version === APP_VERSION && <Badge tone="success">{t("upd.installed")}</Badge>}
                    <span className="ms-auto text-[12px] text-muted">{r.publishedAt ? fmtDate(r.publishedAt.slice(0, 10), lang) : ""}</span>
                  </div>
                  <div className="text-[13px] leading-relaxed whitespace-pre-wrap text-muted" dir="auto">{r.notes || "—"}</div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </Page>
  );
}
