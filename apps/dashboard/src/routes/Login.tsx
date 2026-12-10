import { useState, type FormEvent } from "react";
import { supabase } from "../lib/supabase";
import { Button, Card } from "../components/ui";

export default function Login() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    if (mode === "login") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setError(error.message);
      // success: AuthGate picks up the session automatically
    } else {
      const { error } = await supabase.auth.signUp({ email, password });
      if (error) setError(error.message);
      else setInfo("account created — ab login karo");
    }
    setBusy(false);
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <Card className="w-full max-w-sm space-y-4">
        <div>
          <h1 className="font-bold text-lg">marketingX</h1>
          <p className="text-muted text-sm">personal review dashboard</p>
        </div>

        <div className="flex gap-1 p-0.5 rounded-md bg-hover" role="tablist">
          {(["login", "register"] as const).map((m) => (
            <button
              key={m}
              role="tab"
              aria-selected={mode === m}
              onClick={() => {
                setMode(m);
                setError(null);
                setInfo(null);
              }}
              className={`flex-1 px-3 py-1 text-sm rounded ${
                mode === m ? "bg-surface font-medium shadow-sm" : "text-muted"
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="space-y-3">
          <div className="space-y-1">
            <label htmlFor="email" className="block text-sm font-medium">
              email
            </label>
            <input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full border border-border rounded-md px-3 py-2 text-sm bg-bg"
              placeholder="you@example.com"
              autoFocus
            />
          </div>
          <div className="space-y-1">
            <label htmlFor="password" className="block text-sm font-medium">
              password
            </label>
            <input
              id="password"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full border border-border rounded-md px-3 py-2 text-sm bg-bg"
              placeholder="min 6 characters"
            />
          </div>
          {error && <p className="text-sm text-risk-high" role="alert">{error}</p>}
          {info && <p className="text-sm text-risk-low">{info}</p>}
          <Button type="submit" variant="primary" disabled={busy} className="w-full">
            {busy ? "..." : mode === "login" ? "sign in" : "create account"}
          </Button>
        </form>
      </Card>
    </div>
  );
}
