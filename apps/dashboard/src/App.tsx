import { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route, NavLink, Navigate, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./lib/supabase";
import { api } from "./lib/api";
import { ToastProvider, Button, Skeleton } from "./components/ui";
import { LogOut, Menu as MenuIcon, CircleHelp, LayoutDashboard, FileText, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { ShortcutsHelp, useGlobalShortcuts } from "./features/shortcuts";
import Login from "./routes/Login";
import Queue from "./routes/Queue";
import Dashboard from "./routes/Dashboard";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 10_000 } },
});

const NAV = [
  { to: "/", label: "dashboard", end: true, icon: LayoutDashboard },
  { to: "/posts", label: "posts", icon: FileText },
] as const;


function useTheme() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme || "system");
  function apply(t: "light" | "dark") {
    document.documentElement.dataset.theme = t;
    localStorage.setItem("theme", t);
    setTheme(t);
  }
  return { theme, apply };
}

function SidebarContent({ session, onLogout, closeMenu, collapsed, openHelp }: { session: Session; onLogout: () => void; closeMenu?: () => void; collapsed?: boolean; openHelp?: () => void }) {
  const { theme, apply } = useTheme();
  const { data: cap } = useQuery({ queryKey: ["daily-cap"], queryFn: api.dailyCap, refetchInterval: 30_000 });
  const capFull = cap ? cap.originals_today >= cap.max : false;
  const capPct = cap ? Math.min(100, (cap.originals_today / cap.max) * 100) : 0;

  return (
    <div className="flex flex-col h-full">
      {/* logo */}
      <div className={`h-16 flex items-center gap-2 border-b border-border ${collapsed ? "justify-center px-0" : "px-5"}`}>
        <span className="w-6 h-6 rounded-control bg-accent grid place-items-center text-accent-fg text-xs font-semibold shrink-0">m</span>
        {!collapsed && <span className="font-semibold text-[15px] tracking-tight">marketingX</span>}
      </div>

      <nav className="flex-1 px-2 py-4 space-y-0.5" aria-label="main navigation">
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={"end" in item ? item.end : false}
            onClick={closeMenu}
            title={collapsed ? item.label : undefined}
            className={({ isActive }) =>
              `relative flex items-center gap-2.5 h-10 rounded-control text-sm ${collapsed ? "justify-center px-0" : "px-3"} ${
                isActive
                  ? "bg-accent/10 text-accent-ink font-medium before:absolute before:left-0 before:top-2 before:bottom-2 before:w-0.5 before:bg-accent before:rounded-full"
                  : "text-muted hover:text-ink hover:bg-hover"
              }`
            }
          >
            <item.icon aria-hidden="true" size={15} strokeWidth={1.8} className="shrink-0" />
            {!collapsed && item.label}
          </NavLink>
        ))}
      </nav>

      {/* bottom block */}
      <div className={`pb-4 space-y-4 ${collapsed ? "px-2" : "px-4"}`}>
        {cap && !collapsed && (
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
          {openHelp && (
            <button onClick={openHelp} aria-label="keyboard shortcuts" title="keyboard shortcuts" className="p-1.5 rounded-control hover:bg-hover text-faint hover:text-ink">
              <CircleHelp size={14} strokeWidth={1.8} />
            </button>
          )}
          {!collapsed && (
            <span className="truncate flex-1" title={session.user.email ?? ""}>
              {session.user.email}
            </span>
          )}
          <button onClick={onLogout} aria-label="sign out" title="sign out" className="p-1.5 rounded-control hover:bg-hover text-faint hover:text-ink">
            <LogOut size={14} strokeWidth={1.8} />
          </button>
        </div>

        {!collapsed && (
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
        )}
      </div>
    </div>
  );
}

function Shell({ session, onLogout }: { session: Session; onLogout: () => void }) {
  const navigate = useNavigate();
  const [helpOpen, setHelpOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("sidebar-collapsed") === "1");
  useGlobalShortcuts(navigate, () => setHelpOpen(true));

  function toggleCollapsed() {
    setCollapsed((c) => {
      localStorage.setItem("sidebar-collapsed", c ? "0" : "1");
      return !c;
    });
  }

  return (
    <div className="min-h-screen">
      {/* fixed sidebar — desktop */}
      <aside className={`hidden md:block fixed inset-y-0 left-0 bg-sidebar border-r border-border z-30 transition-[width] duration-200 ${collapsed ? "w-16" : "w-60"}`}>
        <SidebarContent session={session} onLogout={onLogout} collapsed={collapsed} openHelp={() => setHelpOpen(true)} />
        <button
          onClick={toggleCollapsed}
          aria-label={collapsed ? "expand sidebar" : "collapse sidebar"}
          title={collapsed ? "expand sidebar" : "collapse sidebar"}
          className="absolute top-1/2 -translate-y-1/2 -right-3 w-6 h-6 rounded-full bg-surface border border-border grid place-items-center text-faint hover:text-ink hover:border-border-strong z-40"
        >
          {collapsed ? <PanelLeftOpen size={12} strokeWidth={1.8} /> : <PanelLeftClose size={12} strokeWidth={1.8} />}
        </button>
      </aside>

      {/* mobile sidebar overlay */}
      {menuOpen && (
        <div className="md:hidden fixed inset-0 z-40" role="dialog" aria-modal="true" aria-label="navigation menu">
          <div className="absolute inset-0 bg-black/50" onClick={() => setMenuOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-60 bg-sidebar border-r border-border">
            <SidebarContent session={session} onLogout={onLogout} closeMenu={() => setMenuOpen(false)} collapsed={false} openHelp={() => setHelpOpen(true)} />
          </aside>
        </div>
      )}

      {/* mobile menu button — floating, since there is no top bar */}
      <button
        className="md:hidden fixed top-3 left-3 z-30 w-9 h-9 rounded-control bg-surface border border-border grid place-items-center text-muted"
        onClick={() => setMenuOpen(true)}
        aria-label="open menu"
      >
        <MenuIcon size={18} strokeWidth={1.8} />
      </button>

      {/* content */}
      <div className={`flex flex-col min-h-screen transition-[padding] duration-200 ${collapsed ? "md:pl-16" : "md:pl-60"}`}>

        <main className="flex-1 w-full max-w-[960px] mx-auto p-4 sm:p-6">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/posts" element={<Queue />} />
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
