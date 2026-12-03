import { useEffect, useState } from "react";
import { ArrowDownCircle, X } from "lucide-react";
import { useT } from "./lib/i18n";
import { usePrefs } from "./lib/prefs";
import { useRouter, navigate } from "./lib/router";
import { useData } from "./lib/store";
import { scheduleAutoCheck, useUpdates } from "./lib/updates";
import { AppShell } from "./components/shell/shell";
import { Celebrate, ConfirmHost, ContextMenuHost, JobBar, Toaster, TooltipLayer, ZoomIndicator } from "./components/shell/overlays";
import { CommandPalette, ShortcutsPanel } from "./components/shell/palette";
import { Dashboard } from "./pages/Dashboard";
import { DocumentsPage } from "./pages/DocumentsPage";
import { DocPage } from "./pages/DocPage";
import { CategoriesPage, DepartmentsPage, ProfilePage } from "./pages/SetupPages";
import { ReportsPage, TrashPage } from "./pages/MorePages";
import { SettingsPage, UpdatesPage } from "./pages/SettingsPage";

function UpdateBanner() {
  const t = useT();
  const avail = useUpdates((s) => s.available);
  const page = useRouter((s) => s.route.page);
  const [closed, setClosed] = useState<string | null>(() => sessionStorage.getItem("uniarchive.bannerClosed"));
  if (!avail || closed === avail || page === "updates") return null;
  return (
    <div className="u-rise no-print mx-auto mt-4 flex max-w-[1680px] items-center gap-3 px-6 lg:px-8 2xl:px-12">
      <div className="flex flex-1 items-center gap-3 rounded-lg border border-accent/25 bg-accent-soft px-4 py-2.5 text-[13px] text-accent-strong">
        <ArrowDownCircle className="size-4 shrink-0" />
        <span className="flex-1">{t("upd.banner", { v: avail })}</span>
        <button type="button" onClick={() => navigate({ page: "updates" })} className="u-press rounded-md bg-accent px-3 py-1 text-[12.5px] font-semibold text-accent-fg hover:bg-accent-hover">{t("upd.view")}</button>
        <button type="button" aria-label={t("common.close")} onClick={() => { sessionStorage.setItem("uniarchive.bannerClosed", avail); setClosed(avail); }} className="rounded p-1 hover:bg-accent/10"><X className="size-3.5" /></button>
      </div>
    </div>
  );
}

function Routes() {
  const route = useRouter((s) => s.route);
  const key = JSON.stringify(route);
  let el;
  switch (route.page) {
    case "dashboard": el = <Dashboard />; break;
    case "profile": el = <ProfilePage />; break;
    case "departments": el = <DepartmentsPage />; break;
    case "categories": el = <CategoriesPage />; break;
    case "documents": case "incoming": case "outgoing": case "followup": el = <DocumentsPage preset={route.page} />; break;
    case "reports": el = <ReportsPage />; break;
    case "settings": el = <SettingsPage />; break;
    case "updates": el = <UpdatesPage />; break;
    case "trash": el = <TrashPage />; break;
    case "doc": el = <DocPage id={route.id} />; break;
    case "newDoc": el = <DocPage kind={route.kind} />; break;
  }
  return <div key={route.page === "doc" ? "doc" : key}>{el}</div>;
}

export default function App() {
  const load = useData((s) => s.load);
  const lang = usePrefs((s) => s.lang);
  useEffect(() => {
    load().finally(() => {
      const s = document.getElementById("splash");
      if (s) { s.classList.add("gone"); setTimeout(() => s.remove(), 500); }
    });
    scheduleAutoCheck();
  }, [load]);
  useEffect(() => { document.title = lang === "ar" ? "UniArchive — أرشيف الجامعة" : "UniArchive"; }, [lang]);
  return (
    <>
      <AppShell>
        <UpdateBanner />
        <Routes />
      </AppShell>
      <Toaster />
      <ConfirmHost />
      <ContextMenuHost />
      <TooltipLayer />
      <JobBar />
      <ZoomIndicator />
      <Celebrate />
      <CommandPalette />
      <ShortcutsPanel />
    </>
  );
}
