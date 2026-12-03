import { create } from "zustand";
import type { PageId } from "./prefs";
import { usePrefs } from "./prefs";

export type Route = { page: PageId } | { page: "doc"; id: string } | { page: "newDoc"; kind?: string };

interface RouterState {
  route: Route;
  back: Route[];
  fwd: Route[];
  /** Documents opened as tabs (ids). */
  tabs: string[];
  focus: boolean;
  go: (r: Route) => void;
  goBack: () => void;
  goForward: () => void;
  closeTab: (id: string) => void;
  moveTab: (from: number, to: number) => void;
  setFocus: (v: boolean) => void;
}

const same = (a: Route, b: Route) => JSON.stringify(a) === JSON.stringify(b);

export const useRouter = create<RouterState>((set, get) => ({
  route: { page: "dashboard" },
  back: [],
  fwd: [],
  tabs: [],
  focus: false,
  go: (r) => {
    const { route, back, tabs } = get();
    if (same(r, route)) return;
    const nextTabs = r.page === "doc" && !tabs.includes(r.id) ? [...tabs, r.id].slice(-8) : tabs;
    if (r.page === "doc") usePrefs.getState().set("lastDocId", r.id);
    set({ route: r, back: [...back, route].slice(-50), fwd: [], tabs: nextTabs });
  },
  goBack: () => {
    const { back, route, fwd } = get();
    const prev = back[back.length - 1];
    if (!prev) return;
    set({ route: prev, back: back.slice(0, -1), fwd: [route, ...fwd] });
  },
  goForward: () => {
    const { back, route, fwd } = get();
    const next = fwd[0];
    if (!next) return;
    set({ route: next, back: [...back, route], fwd: fwd.slice(1) });
  },
  closeTab: (id) => {
    const { tabs, route } = get();
    const i = tabs.indexOf(id);
    const rest = tabs.filter((x) => x !== id);
    if (route.page === "doc" && route.id === id) {
      const neighbour = rest[Math.min(i, rest.length - 1)];
      set({ tabs: rest, route: neighbour ? { page: "doc", id: neighbour } : { page: "documents" } });
    } else set({ tabs: rest });
  },
  moveTab: (from, to) => {
    const tabs = [...get().tabs];
    const [x] = tabs.splice(from, 1);
    tabs.splice(to, 0, x);
    set({ tabs });
  },
  setFocus: (v) => set({ focus: v }),
}));

export const navigate = (r: Route) => useRouter.getState().go(r);
