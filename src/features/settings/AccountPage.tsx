import { useEffect, useState, type FormEvent } from 'react';
import { useHousehold } from '@/app/session';
import { useMembers } from '@/data/queries';
import { frenchError, requireSupabase } from '@/lib/supabase';
import { Button, Card, ErrorText, Field, Page, PageHeader, SectionTitle, TextInput, useToast } from '@/ui/primitives';

export function AccountPage() {
  const { user, userId, householdId } = useHousehold();
  const members = useMembers();
  const me = members.find((m) => m.user_id === userId);
  const toast = useToast();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (me) setName(me.display_name);
  }, [me]);

  async function saveName(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const { error } = await requireSupabase()
      .from('household_members')
      .update({ display_name: name.trim() })
      .eq('household_id', householdId)
      .eq('user_id', userId);
    if (error) setError(frenchError(error));
    else toast({ message: 'Nom mis à jour' });
  }

  async function savePassword(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError('Le mot de passe doit contenir au moins 8 caractères.');
    const { error } = await requireSupabase().auth.updateUser({ password });
    if (error) setError(frenchError(error));
    else {
      setPassword('');
      toast({ message: 'Mot de passe modifié' });
    }
  }

  return (
    <>
      <PageHeader title="Mon compte" back="/reglages" />
      <Page>
        <Card>
          <p className="text-sm text-slate-500">Adresse e-mail</p>
          <p className="font-medium">{user.email}</p>
        </Card>
        <SectionTitle>Nom affiché</SectionTitle>
        <Card>
          <form onSubmit={saveName} className="flex gap-2">
            <TextInput value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} aria-label="Nom affiché" />
            <Button type="submit" variant="secondary" disabled={!name.trim() || name.trim() === me?.display_name}>
              OK
            </Button>
          </form>
        </Card>
        <SectionTitle>Mot de passe</SectionTitle>
        <Card>
          <form onSubmit={savePassword} className="space-y-3">
            <Field label="Nouveau mot de passe" hint="8 caractères minimum (nécessite une connexion Internet).">
              <TextInput type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
            <Button type="submit" variant="secondary" block disabled={!password}>
              Modifier le mot de passe
            </Button>
          </form>
        </Card>
        <div className="mt-4">
          <ErrorText>{error}</ErrorText>
        </div>
        <SectionTitle>Suppression du compte</SectionTitle>
        <Card>
          <p className="text-sm text-slate-600">
            Pour supprimer vos données : quittez le foyer (ou supprimez-le si vous en êtes le seul membre) depuis
            « Foyer et membres ». La suppression du compte de connexion lui-même se fait depuis le tableau de bord
            Supabase par l’administrateur (voir README).
          </p>
        </Card>
      </Page>
    </>
  );
}
