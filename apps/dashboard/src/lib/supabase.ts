import { createClient } from "@supabase/supabase-js";

// production fallbacks: the anon key is publishable by design (safe for browsers,
// already embedded in the public extension package). env vars override for local dev.
const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? "https://wcnzhzxatawracgdjano.supabase.co";
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ?? "sb_publishable_Jj481R8lwPxlwol45gM6UQ_ZFRfFUle";

// browser client: anon key + user JWT only. service role NEVER belongs here.
export const supabase = createClient(url, anonKey);
