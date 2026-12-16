import { createClient } from "@supabase/supabase-js";

// 1. Paste your Supabase Project URL below (usually https://<project-ref>.supabase.co without /rest/v1/ when using Auth & Storage)
const SUPABASE_URL = "https://vrieeqwfyuujxgshtqob.supabase.co/rest/v1/";

// 2. Paste your Supabase Public (Publishable / Anon) Key below
const SUPABASE_PUBLIC_KEY = "sb_publishable_u7UXxWEjSqGdfWDU5S9ZWA_RLMVs2YA";

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY);
