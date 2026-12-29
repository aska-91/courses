import { useCallback, useEffect, useState } from 'react';
import { useHousehold, useSession } from '@/app/session';
import { useHouseholdRow, useMembers } from '@/data/queries';
import type { Invitation } from '@/data/types';
import { frenchError, requireSupabase } from '@/lib/supabase';
import { Icon } from '@/ui/Icon';
import { Button, Card, ErrorText, IconButton, Page, PageHeader, SectionTitle, TextInput, useToast } from '@/ui/primitives';

const expiryFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

export function HouseholdPage() {
  const { userId, householdId, engine, online } = useHousehold();
  const { clearHousehold } = useSession();
  const household = useHouseholdRow();
  const members = useMembers();
  const toast = useToast();
  const [name, setName] = useState<string | null>(null);
  const [invites, setInvites] = useState<Invitation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isOwner = members.find((m) => m.user_id === userId)?.role === 'owner';
  const client = requireSupabase();

  const loadInvites = useCallback(async () => {
    const { data, error } = await client
      .from('household_invitations')
      .select('*')
      .eq('household_id', householdId)
      .is('accepted_at', null)
      .is('revoked_at', null)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false });
    if (error) setError(frenchError(error));
    else setInvites(data as Invitation[]);
  }, [client, householdId]);

  useEffect(() => {
    if (online) void loadInvites();
  }, [online, loadInvites]);

  async function call(fn: string, args: Record<string, unknown>): Promise<boolean> {
    setError(null);
    const { error } = await client.rpc(fn, args);
    if (error) {
      setError(frenchError(error));
      return false;
    }
    return true;
  }

  async function createInvite() {
    setError(null);
    const { error } = await client.rpc('create_invitation', { p_household: householdId });
    if (error) return setError(frenchError(error));
    await loadInvites();
  }

  async function share(code: string) {
    const url = `${window.location.origin}/?code=${code}`;
    const text = `Rejoins notre foyer sur Courses : ouvre ${url} puis crée ton compte. Code d’invitation : ${code}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Invitation Courses', text });
        return;
      } catch {
        /* partage annulé */
      }
    }
    await navigator.clipboard?.writeText(text);
    toast({ message: 'Invitation copiée dans le presse-papiers' });
  }

  async function leave() {
    if (!window.confirm('Quitter ce foyer ? Vous n’aurez plus accès à ses listes et à son historique.')) return;
    if (await call('leave_household', { p_household: householdId })) clearHousehold();
  }

  async function destroy() {
    const answer = window.prompt(
      `Suppression DÉFINITIVE du foyer « ${household?.name} » et de toutes ses données (listes, historique, prix) pour tous ses membres.\nPensez à exporter vos données avant.\n\nTapez SUPPRIMER pour confirmer :`,
    );
    if (answer !== 'SUPPRIMER') return;
    if (await call('delete_household', { p_household: householdId })) clearHousehold();
  }

  return (
    <>
      <PageHeader title="Foyer et membres" back="/reglages" />
      <Page>
        <SectionTitle>Nom du foyer</SectionTitle>
        <Card>
          <div className="flex gap-2">
            <TextInput value={name ?? household?.name ?? ''} maxLength={80} onChange={(e) => setName(e.target.value)} aria-label="Nom du foyer" />
            <Button
              variant="secondary"
              disabled={!name?.trim() || name.trim() === household?.name}
              onClick={async () => {
                const { error } = await client.from('households').update({ name: name!.trim() }).eq('id', householdId);
                if (error) setError(frenchError(error));
                else {
                  setName(null);
                  void engine.sync();
                }
              }}
            >
              OK
            </Button>
          </div>
        </Card>

        <SectionTitle>Membres</SectionTitle>
        <Card className="p-0">
          <ul className="divide-y divide-slate-100">
            {members.map((m) => (
              <li key={m.user_id} className="flex min-h-14 items-center gap-3 pl-4 pr-1">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 font-semibold text-brand-800">
                  {m.display_name.charAt(0).toUpperCase()}
                </span>
                <span className="flex-1">
                  <span className="block font-medium">
                    {m.display_name} {m.user_id === userId && <span className="text-slate-400">(vous)</span>}
                  </span>
                  <span className="block text-xs text-slate-500">{m.role === 'owner' ? 'Propriétaire' : 'Membre'}</span>
                </span>
                {isOwner && m.user_id !== userId && (
                  <>
                    <IconButton
                      icon="star"
                      label={`Transmettre la propriété à ${m.display_name}`}
                      onClick={async () => {
                        if (window.confirm(`Faire de ${m.display_name} le propriétaire du foyer ?`) &&
                          (await call('transfer_ownership', { p_household: householdId, p_user: m.user_id }))) void engine.sync();
                      }}
                    />
                    <IconButton
                      icon="trash"
                      label={`Retirer ${m.display_name}`}
                      onClick={async () => {
                        if (window.confirm(`Retirer ${m.display_name} du foyer ?`) &&
                          (await call('remove_member', { p_household: householdId, p_user: m.user_id }))) void engine.sync();
                      }}
                    />
                  </>
                )}
              </li>
            ))}
          </ul>
        </Card>

        <SectionTitle>Inviter quelqu’un</SectionTitle>
        <Card className="space-y-3">
          <p className="text-sm text-slate-600">
            Générez un code (valable 7 jours, utilisable une fois) et envoyez-le à la personne. Elle crée son compte
            puis choisit « Rejoindre un foyer ».
          </p>
          {!online ? (
            <p className="text-sm text-amber-700">Connexion Internet nécessaire pour gérer les invitations.</p>
          ) : (
            <>
              {invites?.map((inv) => (
                <div key={inv.id} className="flex items-center gap-2 rounded-xl bg-slate-50 p-3">
                  <div className="flex-1">
                    <div className="font-mono text-xl font-bold tracking-[0.25em]">{inv.code}</div>
                    <div className="text-xs text-slate-500">Expire le {expiryFmt.format(new Date(inv.expires_at))}</div>
                  </div>
                  <IconButton icon="share" label="Partager l’invitation" onClick={() => void share(inv.code)} />
                  <IconButton
                    icon="x"
                    label="Annuler l’invitation"
                    onClick={async () => {
                      if (await call('revoke_invitation', { p_invitation: inv.id })) await loadInvites();
                    }}
                  />
                </div>
              ))}
              <Button block icon="plus" onClick={() => void createInvite()}>
                Générer un code d’invitation
              </Button>
            </>
          )}
        </Card>
        <div className="mt-3">
          <ErrorText>{error}</ErrorText>
        </div>

        <SectionTitle>Zone sensible</SectionTitle>
        <Card className="space-y-2">
          <Button variant="secondary" block icon="logout" onClick={() => void leave()} disabled={!online}>
            Quitter le foyer
          </Button>
          {isOwner && (
            <Button variant="danger" block icon="trash" onClick={() => void destroy()} disabled={!online}>
              Supprimer le foyer et toutes ses données
            </Button>
          )}
          <p className="flex items-start gap-1 text-xs text-slate-500">
            <Icon name="alert" size={14} className="mt-0.5 shrink-0" />
            Le propriétaire doit transmettre son rôle avant de quitter un foyer comptant d’autres membres.
          </p>
        </Card>
      </Page>
    </>
  );
}
