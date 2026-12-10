import { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route, NavLink, Navigate, useNavigate, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./lib/supabase";
import { api } from "./lib/api";
import { ToastProvider, Button, Skeleton } from "./components/ui";
import { Inbox, Sparkles, Send, DollarSign, LogOut, Menu as MenuIcon, CircleHelp } from "lucide-react";
import { ShortcutsHelp, useGlobalShortcuts } from "./features/shortcuts";
import Login from "./routes/Login";
import Queue from "./routes/Queue";
import Candidates from "./routes/Candidates";
import Posts from "./routes/Posts";
import Costs from "./routes/Costs";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 10_000 } },
});

const NAV = [
  { to: "/", label: "queue", end: true, icon: Inbox },
  { to: "/candidates", label: "candidates", icon: Sparkles },
  { to: "/posts", label: "posts", icon: Send },
  { to: "/costs", label: "costs", icon: DollarSign },
] as const;

const PAGE_META: Record<string, { title: string; desc: string }> = {
  "/": { title: "Queue", desc: "review drafts and open them in X" },
  "/candidates": { title: "Candidates", desc: "post-worthy moments found by the pipeline" },
  "/posts": { title: "Posts", desc: "everything you opened, scheduled or posted" },
  "/costs": { title: "Costs", desc: "llm spend against the monthly target" },
};

function useTheme() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || "system");
  function apply(t: "light" | "dark") {
    document.documentElement.dataset.theme = t;
    localStorage.setItem("theme", t);
    setTheme(t);
  }
  return { theme, apply };
}

function SidebarContent({ session, onLogout, closeMenu }: { session: Session; onLogout: () => void; closeMenu?: () => void }) {
  const { theme, apply } = useTheme();
  const { data: cap } = useQuery({ queryKey: ["daily-cap"], queryFn: api.dailyCap, refetchInterval: 30_000 });
  const { data: queueCount } = useQuery({
    queryKey: ["drafts-count"],
    queryFn: async () => (await api.drafts()).length,
    refetchInterval: 30_000,
  });
  const capFull = cap ? cap.originals_today >= cap.max : false;
  const capPct = cap ? Math.min(100, (cap.originals_today / cap.max) * 100) : 0;

  return (
    <div className="flex flex-col h-full">
      {/* logo */}
      <div className="h-16 flex items-center gap-2 px-5 border-b border-border">
        <span className="w-6 h-6 rounded-control bg-accent grid place-items-center text-accent-fg text-xs font-semibold">m</span>
        <span className="font-semibold text-[15px] tracking-tight">marketingX</span>
      </div>

      {/* nav */}
      <nav className="flex-1 px-3 py-4 space-y-0.5" aria-label="main navigation">
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={"end" in item ? item.end : false}
            onClick={closeMenu}
            className={({ isActive }) =>
              `relative flex items-center gap-2.5 h-10 px-3 rounded-control text-sm ${
                isActive
                  ? "bg-accent/10 text-accent-ink font-medium before:absolute before:left-0 before:top-2 before:bottom-2 before:w-0.5 before:bg-accent before:rounded-full"
                  : "text-muted hover:text-ink hover:bg-hover"
              }`
            }
          >
            <item.icon aria-hidden="true" size={15} strokeWidth={1.8} className="shrink-0" />
            {item.label}
            {item.label === "queue" && (queueCount ?? 0) > 0 && (
              <span className="ml-auto text-xs px-1.5 py-0.5 rounded-full bg-hover text-muted tabular-nums">
                {queueCount}
              </span>
            )}
          </NavLink>
        ))}
      </nav>

      {/* bottom block */}
      <div className="px-4 pb-4 space-y-4">
        {cap && (
          <div className="bg-raised border border-border rounded-control p-3 space-y-2">
            <div className="flex justify-between items-baseline">
              <span className="text-xs text-faint uppercase tracking-wide">daily cap</span>
              <span className={`text-xs tabular-nums ${capFull ? "text-risk-med" : "text-muted"}`}>
                {cap.originals_today} / {cap.max}
              </span>
            </div>
            <div className="h-1 rounded-full bg-hover overflow-hidden">
              <div
                className={`h-full rounded-full ${capFull ? "bg-risk-med" : "bg-accent"}`}
                style={{ width: `${capPct}%` }}
              />
            </div>
            <p className="text-xs text-faint">originals today</p>
          </div>
        )}

        <div className="flex items-center gap-2 text-xs text-muted">
          <span className="truncate flex-1" title={session.user.email ?? ""}>
            {session.user.email}
          </span>
          <button onClick={onLogout} aria-label="sign out" title="sign out" className="p-1.5 rounded-control hover:bg-hover text-faint hover:text-ink">
            <LogOut size={14} strokeWidth={1.8} />
          </button>
        </div>

        <div className="flex rounded-control border border-border overflow-hidden" role="group" aria-label="theme">
          {(["light", "dark"] as const).map((t) => (
            <button
              key={t}
              onClick={() => apply(t)}
              aria-pressed={theme === t}
              className={`flex-1 py-1.5 text-xs capitalize ${theme === t ? "bg-hover text-ink font-medium" : "text-faint hover:text-muted"}`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function Shell({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [helpOpen, setHelpOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  useGlobalShortcuts(navigate, () => setHelpOpen(true));
  const meta = PAGE_META[location.pathname] ?? PAGE_META["/"];

  useEffect(() => setMenuOpen(false), [location.pathname]);

  return (
    <div className="min-h-screen">
      {/* fixed sidebar — desktop */}
      <aside className="hidden md:block fixed inset-y-0 left-0 w-60 bg-sidebar border-r border-border z-30">
        <SidebarContent session={session} onLogout={onLogout} />
      </aside>

      {/* mobile sidebar overlay */}
      {menuOpen && (
        <div className="md:hidden fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="navigation menu">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMenuOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-60 bg-sidebar border-r border-border">
            <SidebarContent session={session} onLogout={onLogout} closeMenu={() => setMenuOpen(false)} />
          </aside>
        </div>
      )}

      {/* content */}
      <div className="md:pl-60 flex flex-col min-h-screen">
        <header className="border-b border-border px-4 sm:px-6">
          <div className="max-w-[960px] mx-auto flex items-center gap-3 h-16">
            <button
              className="md:hidden p-2 -ml-2 rounded-control text-muted hover:bg-hover"
              onClick={() => setMenuOpen(true)}
              aria-label="open menu"
            >
              <MenuIcon size={18} strokeWidth={1.8} />
            </button>
            <div className="min-w-0">
              <h1 className="text-xl font-semibold leading-tight">{meta.title}</h1>
              <p className="text-xs text-muted truncate">{meta.desc}</p>
            </div>
            <div className="ml-auto flex items-center gap-1">
              <Button variant="ghost" onClick={() => window.location.reload()} className="text-sm">
                refresh
              </Button>
              <button
                onClick={() => setHelpOpen(true)}
                className="w-8 h-8 rounded-control text-muted hover:bg-hover text-sm"
                aria-label="keyboard shortcuts"
                title="keyboard shortcuts (?)"
              >
                <CircleHelp size={15} strokeWidth={1.8} className="mx-auto" />
              </button>
            </div>
          </div>
        </header>
        <main className="flex-1 w-full max-w-[960px] mx-auto p-4 sm:p-6">
          <Routes>
            <Route path="/" element={<Queue />} />
            <Route path="/candidates" element={<Candidates />} />
            <Route path="/posts" element={<Posts />} />
            <Route path="/costs" element={<Costs />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
      <ShortcutsHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}

function AuthGate() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, []);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Skeleton className="w-64 h-24" />
      </div>
    );
  }
  if (!session) return <Login />;
  return <Shell session={session} onLogout={() => supabase.auth.signOut()} />;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <BrowserRouter>
          <AuthGate />
        </BrowserRouter>
      </ToastProvider>
    </QueryClientProvider>
  );
}
