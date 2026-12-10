import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

if (!url || !anonKey) {
  // surface misconfig clearly instead of failing silently
  console.error("Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY — copy .env.example to .env.local");
}

// browser client: anon key + user JWT only. service role NEVER belongs here.
export const supabase = createClient(url ?? "http://localhost", anonKey ?? "missing");
