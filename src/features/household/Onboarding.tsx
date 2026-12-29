import { useState, type FormEvent } from 'react';
import { signOut, useSession } from '@/app/session';
import { frenchError, requireSupabase } from '@/lib/supabase';
import { Button, Card, ErrorText, Field, TextInput } from '@/ui/primitives';

function pendingInviteCode(): string {
  const fromUrl = new URLSearchParams(window.location.search).get('code');
  if (fromUrl) sessionStorage.setItem('courses.inviteCode', fromUrl);
  return (fromUrl ?? sessionStorage.getItem('courses.inviteCode') ?? '').toUpperCase();
}

/** Premier lancement : créer un foyer ou rejoindre celui d'un proche. */
export function Onboarding() {
  const { state, selectHousehold } = useSession();
  const initialCode = pendingInviteCode();
  const [mode, setMode] = useState<'create' | 'join'>(initialCode ? 'join' : 'create');
  const [name, setName] = useState('');
  const [householdName, setHouseholdName] = useState('Notre foyer');
  const [code, setCode] = useState(initialCode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (state.status !== 'noHousehold') return null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const client = requireSupabase();
      const res =
        mode === 'create'
          ? await client.rpc('create_household', { p_name: householdName.trim(), p_display_name: name.trim() })
          : await client.rpc('accept_invitation', { p_code: code.trim(), p_display_name: name.trim() });
      if (res.error) throw res.error;
      sessionStorage.removeItem('courses.inviteCode');
      selectHousehold(res.data as string);
    } catch (err) {
      setError(frenchError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pt-safe mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-10">
      <h1 className="text-2xl font-bold">Bienvenue !</h1>
      <p className="mt-1 text-slate-600">
        Les listes, l’historique et les prix sont partagés entre les membres d’un même foyer.
      </p>

      <div className="mt-6 grid grid-cols-2 gap-3">
        {(['create', 'join'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            aria-pressed={mode === m}
            className={`rounded-2xl p-4 text-left ring-2 ${mode === m ? 'bg-brand-50 ring-brand-600' : 'bg-white ring-slate-200'}`}
          >
            <span className="block font-semibold">{m === 'create' ? 'Créer un foyer' : 'Rejoindre un foyer'}</span>
            <span className="mt-1 block text-xs text-slate-500">
              {m === 'create' ? 'Je suis le premier à utiliser Courses' : 'J’ai reçu un code d’invitation'}
            </span>
          </button>
        ))}
      </div>

      <Card className="mt-6">
        <form onSubmit={submit} className="space-y-4">
          <Field label="Votre prénom" hint="Visible par les autres membres du foyer.">
            <TextInput required maxLength={60} autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          {mode === 'create' ? (
            <Field label="Nom du foyer">
              <TextInput required maxLength={80} value={householdName} onChange={(e) => setHouseholdName(e.target.value)} />
            </Field>
          ) : (
            <Field label="Code d’invitation" hint="8 caractères, valable 7 jours.">
              <TextInput
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))}
                autoCapitalize="characters"
                autoComplete="off"
                className="font-mono tracking-[0.3em]"
              />
            </Field>
          )}
          <ErrorText>{error}</ErrorText>
          <Button type="submit" block disabled={busy}>
            {busy ? 'Patientez…' : mode === 'create' ? 'Créer le foyer' : 'Rejoindre'}
          </Button>
        </form>
      </Card>

      <p className="mt-6 text-center text-sm text-slate-500">
        Connecté en tant que {state.user.email}.{' '}
        <button type="button" className="font-semibold text-brand-700" onClick={() => void signOut()}>
          Se déconnecter
        </button>
      </p>
    </div>
  );
}
