import { createClient } from "@supabase/supabase-js";

// 1. Paste your Supabase Project URL below (root URL only, without /rest/v1/)
export const SUPABASE_URL = "https://vrieeqwfyuujxgshtqob.supabase.co";

// 2. Paste your Supabase Public (Publishable / Anon) Key below
export const SUPABASE_PUBLIC_KEY = "sb_publishable_u7UXxWEjSqGdfWDU5S9ZWA_RLMVs2YA";

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY);
