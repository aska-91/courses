import { useState, type FormEvent } from 'react';
import { frenchError, requireSupabase } from '@/lib/supabase';
import { Button, ErrorText, Field, TextInput } from '@/ui/primitives';

type Mode = 'login' | 'signup' | 'reset';

export function AuthScreen() {
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    const auth = requireSupabase().auth;
    try {
      if (mode === 'login') {
        const { error } = await auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      } else if (mode === 'signup') {
        if (password.length < 8) throw new Error('Password should be at least 8 characters');
        const { data, error } = await auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        if (!data.session) {
          setInfo(
            'Compte créé. Ouvrez le lien de confirmation reçu par e-mail, puis revenez ici pour vous connecter.',
          );
          setMode('login');
        }
      } else {
        const { error } = await auth.resetPasswordForEmail(email.trim(), {
          redirectTo: `${window.location.origin}/reglages/mot-de-passe`,
        });
        if (error) throw error;
        setInfo('Si un compte existe pour cette adresse, un e-mail de réinitialisation vient d’être envoyé.');
        setMode('login');
      }
    } catch (err) {
      setError(frenchError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pt-safe flex min-h-dvh flex-col items-center justify-center px-6 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <img src="/favicon.svg" alt="" className="mx-auto mb-4 h-16 w-16" />
          <h1 className="text-3xl font-bold">Courses</h1>
          <p className="mt-1 text-slate-500">Les courses du foyer, partagées et sans oubli.</p>
        </div>

        {mode !== 'reset' && (
          <div role="tablist" className="mb-6 grid grid-cols-2 rounded-xl bg-slate-200/70 p-1">
            {(['login', 'signup'] as const).map((m) => (
              <button
                key={m}
                role="tab"
                aria-selected={mode === m}
                type="button"
                onClick={() => {
                  setMode(m);
                  setError(null);
                }}
                className={`min-h-10 rounded-lg text-sm font-semibold ${mode === m ? 'bg-white shadow-sm' : 'text-slate-600'}`}
              >
                {m === 'login' ? 'Se connecter' : 'Créer un compte'}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={submit} className="space-y-4">
          <Field label="Adresse e-mail">
            <TextInput
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          {mode !== 'reset' && (
            <Field label="Mot de passe" hint={mode === 'signup' ? '8 caractères minimum.' : undefined}>
              <TextInput
                type="password"
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                required
                minLength={mode === 'signup' ? 8 : undefined}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
          )}
          <ErrorText>{error}</ErrorText>
          {info && <p className="rounded-xl bg-brand-50 px-3 py-2 text-sm text-brand-800">{info}</p>}
          <Button type="submit" block disabled={busy}>
            {busy
              ? 'Patientez…'
              : mode === 'login'
                ? 'Se connecter'
                : mode === 'signup'
                  ? 'Créer mon compte'
                  : 'Envoyer le lien'}
          </Button>
        </form>

        <div className="mt-4 text-center">
          {mode === 'reset' ? (
            <Button variant="ghost" onClick={() => setMode('login')}>
              Retour à la connexion
            </Button>
          ) : (
            mode === 'login' && (
              <Button variant="ghost" onClick={() => setMode('reset')}>
                Mot de passe oublié ?
              </Button>
            )
          )}
        </div>
      </div>
    </div>
  );
}
