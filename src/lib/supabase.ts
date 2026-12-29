import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
// Clé publique : nouvelle clé « publishable » ou ancienne clé « anon ».
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY) as
  | string
  | undefined;

export const isSupabaseConfigured = Boolean(url && key);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(url!, key!, {
      auth: {
        persistSession: true, // session conservée : l'application s'ouvre hors ligne
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export function requireSupabase(): SupabaseClient {
  if (!supabase) throw new Error('Supabase n’est pas configuré');
  return supabase;
}

/** Message d'erreur lisible en français pour les erreurs Supabase courantes. */
export function frenchError(e: unknown): string {
  const raw = e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  const map: Array<[RegExp, string]> = [
    [/Invalid login credentials/i, 'Adresse e-mail ou mot de passe incorrect.'],
    [/Email not confirmed/i, 'Adresse e-mail non confirmée : ouvrez le lien reçu par e-mail.'],
    [/User already registered/i, 'Un compte existe déjà avec cette adresse.'],
    [/Password should be at least/i, 'Le mot de passe doit contenir au moins 8 caractères.'],
    [/rate limit/i, 'Trop de tentatives, réessayez dans quelques minutes.'],
    [/Failed to fetch|NetworkError|fetch failed|Load failed/i, 'Connexion impossible : vérifiez votre accès à Internet.'],
    [/invalid format|Unable to validate email/i, 'Adresse e-mail invalide.'],
  ];
  for (const [re, msg] of map) if (re.test(raw)) return msg;
  return raw;
}
