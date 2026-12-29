import { useLiveQuery } from 'dexie-react-hooks';
import { useHousehold } from '@/app/session';
import { useConflicts } from '@/data/queries';
import type { SyncedTable } from '@/data/types';
import { Button, Card, Page, PageHeader, SectionTitle, useToast } from '@/ui/primitives';

const TABLE_LABELS: Record<string, string> = {
  categories: 'catégories', stores: 'enseignes', store_locations: 'magasins', products: 'produits',
  product_variants: 'références', shopping_lists: 'listes', list_items: 'articles', shopping_trips: 'courses',
  purchases: 'achats', price_observations: 'prix', rpc: 'validations',
};

const timeFmt = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'medium' });

function display(v: unknown): string {
  if (v == null || v === '') return '(vide)';
  if (typeof v === 'boolean') return v ? 'oui' : 'non';
  return String(v);
}

export function SyncPage() {
  const { db, engine, repo, sync, online, realtime } = useHousehold();
  const conflicts = useConflicts();
  const toast = useToast();
  const pendingByTable = useLiveQuery(async () => {
    const m = new Map<string, number>();
    for (const e of await db.outbox.toArray()) m.set(e.table ?? 'rpc', (m.get(e.table ?? 'rpc') ?? 0) + 1);
    return [...m.entries()];
  }, [db]);
  const lastError = useLiveQuery(async () => (await db.outbox.orderBy('seq').first())?.lastError, [db]);

  return (
    <>
      <PageHeader title="Synchronisation" back="/reglages" />
      <Page>
        <Card className="space-y-2 text-sm">
          <div className="flex justify-between">
            <span className="text-slate-600">Réseau</span>
            <span className="font-medium">{online ? 'Connecté' : 'Hors ligne'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600">Temps réel</span>
            <span className="font-medium">{realtime ? 'Actif' : 'Inactif (synchronisation périodique)'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600">Dernière synchronisation</span>
            <span className="font-medium">{sync.lastSyncAt ? timeFmt.format(new Date(sync.lastSyncAt)) : '—'}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-600">Modifications en attente</span>
            <span className="font-medium">{sync.pending}</span>
          </div>
          {pendingByTable && pendingByTable.length > 0 && (
            <p className="text-xs text-slate-500">
              {pendingByTable.map(([t, n]) => `${n} ${TABLE_LABELS[t] ?? t}`).join(', ')}
            </p>
          )}
          {(sync.lastError || lastError) && <p className="text-xs text-red-600">Dernière erreur : {sync.lastError ?? lastError}</p>}
        </Card>
        <p className="mt-2 px-1 text-xs text-slate-500">
          Vos modifications sont enregistrées immédiatement sur cet appareil, même hors ligne, puis envoyées dès que
          la connexion le permet. Rien n’est perdu si vous fermez l’application.
        </p>

        <div className="mt-4 grid gap-2">
          <Button icon="refresh" onClick={() => void engine.sync()}>
            Synchroniser maintenant
          </Button>
          <Button
            variant="secondary"
            onClick={async () => {
              await engine.resetCursors();
              await engine.sync();
              toast({ message: 'Données relues depuis le serveur' });
            }}
          >
            Tout relire depuis le serveur
          </Button>
        </div>

        <SectionTitle
          action={
            conflicts.length > 0 && (
              <button type="button" className="text-sm font-semibold text-brand-700" onClick={() => void db.conflicts.clear()}>
                Tout marquer comme vu
              </button>
            )
          }
        >
          Conflits et refus ({conflicts.length})
        </SectionTitle>
        {conflicts.length === 0 ? (
          <p className="px-1 text-sm text-slate-500">
            Aucun. Si deux personnes modifient la même information en même temps, la première arrivée est conservée et
            l’autre est prévenue ici, sans écrasement silencieux.
          </p>
        ) : (
          <div className="space-y-3">
            {conflicts.map((c) => (
              <Card key={c.id} className="space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold">{c.label}</span>
                  <span className="text-xs text-slate-400">{timeFmt.format(new Date(c.createdAt))}</span>
                </div>
                <p className="text-sm text-slate-600">{c.message}</p>
                {c.kind === 'field' && (
                  <p className="text-sm">
                    Votre valeur : <strong>{display(c.localValue)}</strong> · valeur conservée : <strong>{display(c.remoteValue)}</strong>
                  </p>
                )}
                <div className="flex gap-2">
                  {c.kind === 'field' && c.field && c.table !== 'rpc' && (
                    <Button
                      variant="secondary"
                      className="flex-1"
                      onClick={async () => {
                        await repo.update(c.table as SyncedTable, c.rowId, { [c.field!]: c.localValue } as never);
                        await db.conflicts.delete(c.id!);
                      }}
                    >
                      Réappliquer ma valeur
                    </Button>
                  )}
                  <Button variant="ghost" className="flex-1" onClick={() => void db.conflicts.delete(c.id!)}>
                    OK
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </Page>
    </>
  );
}
