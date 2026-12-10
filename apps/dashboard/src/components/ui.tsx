import { createPortal } from "react-dom";
import { X, MoreHorizontal } from "lucide-react";
import {
  type ReactNode,
  type ButtonHTMLAttributes,
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
} from "react";

// ---------- Button ----------
// hierarchy: one primary per card/view; everything else ghost or subtle secondary
type BtnVariant = "primary" | "secondary" | "ghost" | "destructive";

export function Button({
  variant = "secondary",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant }) {
  const styles: Record<BtnVariant, string> = {
    primary: "bg-accent text-accent-fg font-semibold hover:bg-accent-hover",
    secondary: "bg-hover text-ink hover:bg-border",
    ghost: "text-muted hover:text-ink hover:bg-hover",
    destructive: "text-risk-high hover:bg-hover",
  };
  return (
    <button
      {...props}
      className={`px-3 py-1.5 text-sm rounded-control font-medium disabled:opacity-40 disabled:cursor-not-allowed ${styles[variant]} ${className}`}
    />
  );
}

// ---------- StatusDot: small dot + text label (replaces colored pills) ----------
export function StatusDot({
  tone,
  children,
  title,
}: {
  tone: "low" | "med" | "high" | "neutral" | "accent";
  children: ReactNode;
  title?: string;
}) {
  const colors = {
    low: "bg-risk-low",
    med: "bg-risk-med",
    high: "bg-risk-high",
    neutral: "bg-faint",
    accent: "bg-accent",
  };
  return (
    <span title={title} className="inline-flex items-center gap-1.5 text-xs text-muted">
      <span className={`w-1.5 h-1.5 rounded-full ${colors[tone]}`} aria-hidden="true" />
      {children}
    </span>
  );
}

// ---------- Card: 1px border, 10px radius, no shadow, 20px padding ----------
export function Card({ children, className = "", muted = false }: { children: ReactNode; className?: string; muted?: boolean }) {
  return (
    <div className={`bg-surface border border-border rounded-card p-5 ${muted ? "opacity-50" : ""} ${className}`}>
      {children}
    </div>
  );
}

// ---------- Menu: minimal dropdown for secondary/destructive actions ----------
export function Menu({ items, label = "" }: { items: Array<{ label: string; onClick: () => void; danger?: boolean }>; label?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function close(e: MouseEvent) {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    }
    function esc(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative inline-block">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="more actions"
        className="px-2 py-1 text-sm rounded-md text-muted hover:text-ink hover:bg-hover"
      >
        {label || <MoreHorizontal size={16} strokeWidth={1.8} />}
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full mt-1 z-30 min-w-[140px] bg-surface border border-border rounded-md py-1 shadow-lg"
        >
          {items.map((item) => (
            <button
              key={item.label}
              role="menuitem"
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
              className={`w-full text-left px-3 py-1.5 text-sm hover:bg-hover ${
                item.danger ? "text-risk-high" : "text-ink"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- Toast (aria-live) ----------
interface Toast {
  id: number;
  message: string;
  tone: "info" | "error";
}
const ToastCtx = createContext<(message: string, tone?: "info" | "error") => void>(() => {});

export function useToast() {
  return useContext(ToastCtx);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((message: string, tone: "info" | "error" = "info") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="fixed bottom-4 right-4 z-50 space-y-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`px-4 py-2 rounded-md border border-border bg-surface text-sm ${
              t.tone === "error" ? "text-risk-high" : "text-ink"
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

// ---------- Sheet ----------
export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative bg-surface border border-border rounded-t-xl sm:rounded-card w-full sm:max-w-md p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-[15px]">{title}</h2>
          <Button variant="ghost" onClick={onClose} aria-label="close dialog"><X size={16} strokeWidth={1.8} /></Button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

// ---------- Skeleton ----------
export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}

// ---------- Empty state ----------
export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="text-center py-16 space-y-2">
      <p className="text-muted font-medium">{title}</p>
      {hint && <p className="text-faint text-sm">{hint}</p>}
    </div>
  );
}
