import * as vscode from "vscode";
import { cfg } from "./config";

const KEY_TOKEN = "marketingx.accessToken";
const KEY_REFRESH = "marketingx.refreshToken";
const KEY_EXPIRY = "marketingx.expiresAt";
const KEY_EMAIL = "marketingx.email";

type Session = { accessToken: string; refreshToken: string; expiresAt: number };

export class Auth {
  constructor(private secrets: vscode.SecretStorage) {}

  async session(): Promise<Session | null> {
    const accessToken = await this.secrets.get(KEY_TOKEN);
    const refreshToken = await this.secrets.get(KEY_REFRESH);
    const expiresAt = Number((await this.secrets.get(KEY_EXPIRY)) ?? 0);
    if (!accessToken || !refreshToken) return null;
    // refresh if expiring within 5 minutes
    if (Date.now() > expiresAt - 5 * 60_000) {
      return this.refresh(refreshToken);
    }
    return { accessToken, refreshToken, expiresAt };
  }

  private async refresh(refreshToken: string): Promise<Session | null> {
    const { supabaseUrl, supabaseAnonKey } = cfg();
    try {
      const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=refresh_token`, {
        method: "POST",
        headers: { "content-type": "application/json", apikey: supabaseAnonKey },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });
      if (!res.ok) {
        await this.signOut();
        return null;
      }
      const data = (await res.json()) as {
        access_token: string;
        refresh_token: string;
        expires_in: number;
      };
      const session: Session = {
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt: Date.now() + data.expires_in * 1000,
      };
      await this.store(session);
      return session;
    } catch {
      return null; // offline — caller should queue
    }
  }

  private async store(s: Session) {
    await this.secrets.store(KEY_TOKEN, s.accessToken);
    await this.secrets.store(KEY_REFRESH, s.refreshToken);
    await this.secrets.store(KEY_EXPIRY, String(s.expiresAt));
  }

  /** Sign in with email + password — credentials go straight to supabase, never stored. */
  async signIn(email: string, password: string): Promise<boolean> {
    const { supabaseUrl, supabaseAnonKey } = cfg();
    try {
      const res = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
        method: "POST",
        headers: { "content-type": "application/json", apikey: supabaseAnonKey },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) return false;
      const data = (await res.json()) as {
        access_token: string;
        refresh_token: string;
        expires_in: number;
        user?: { email?: string };
      };
      await this.store({
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt: Date.now() + data.expires_in * 1000,
      });
      if (data.user?.email) await this.secrets.store(KEY_EMAIL, data.user.email);
      return true;
    } catch {
      return false;
    }
  }

  async email(): Promise<string | null> {
    return (await this.secrets.get(KEY_EMAIL)) ?? null;
  }

  async signOut() {
    await this.secrets.delete(KEY_TOKEN);
    await this.secrets.delete(KEY_REFRESH);
    await this.secrets.delete(KEY_EXPIRY);
    await this.secrets.delete(KEY_EMAIL);
  }
}
