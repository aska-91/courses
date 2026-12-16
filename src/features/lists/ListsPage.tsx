import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useHousehold } from '@/app/session';
import { SyncBadge } from '@/app/Layout';
import { useListCounts, useLists, useStores } from '@/data/queries';
import type { ShoppingList } from '@/data/types';
import { Icon } from '@/ui/Icon';
import { Button, EmptyState, Field, Page, PageHeader, SectionTitle, Sheet, Spinner, TextInput } from '@/ui/primitives';

export function ListCard({ list, counts }: { list: ShoppingList; counts?: { remaining: number; checked: number } }) {
  const stores = useStores();
  const store = stores?.find((s) => s.id === list.store_id);
  const remaining = counts?.remaining ?? 0;
  return (
    <Link
      to={`/listes/${list.id}`}
      className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200/70 active:bg-slate-50"
    >
      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
        <Icon name={list.kind === 'template' ? 'copy' : 'list'} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold">{list.name}</div>
        <div className="text-sm text-slate-500">
          {remaining === 0 ? 'Rien à acheter' : `${remaining} article${remaining > 1 ? 's' : ''} à acheter`}
          {counts?.checked ? ` · ${counts.checked} dans le panier` : ''}
          {store ? ` · ${store.name}` : ''}
        </div>
      </div>
      <Icon name="chevronRight" className="text-slate-400" />
    </Link>
  );
}

export function CreateListSheet({ open, onClose, kind = 'standard' }: { open: boolean; onClose: () => void; kind?: ShoppingList['kind'] }) {
  const { repo } = useHousehold();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const list = await repo.insert('shopping_lists', {
      name: name.trim(),
      notes: null,
      store_id: null,
      kind,
      position: 0,
      archived_at: null,
    });
    setName('');
    onClose();
    navigate(`/listes/${list.id}`);
  }
  return (
    <Sheet open={open} onClose={onClose} title={kind === 'template' ? 'Nouveau modèle' : 'Nouvelle liste'}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nom">
          <TextInput
            autoFocus
            required
            maxLength={80}
            value={name}
            placeholder={kind === 'template' ? 'Ex. Courses de base' : 'Ex. Courses de la semaine'}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Button type="submit" block>
          Créer
        </Button>
      </form>
    </Sheet>
  );
}

export function ListsPage() {
  const lists = useLists();
  const counts = useListCounts();
  const [creating, setCreating] = useState<ShoppingList['kind'] | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const active = lists?.filter((l) => l.kind === 'standard' && !l.archived_at) ?? [];
  const templates = lists?.filter((l) => l.kind === 'template' && !l.archived_at) ?? [];
  const archived = lists?.filter((l) => l.archived_at) ?? [];

  return (
    <>
      <PageHeader title="Mes listes" actions={<SyncBadge />} />
      <Page>
        {!lists ? (
          <Spinner />
        ) : (
          <>
            <div className="space-y-3">
              {active.map((l) => (
                <ListCard key={l.id} list={l} counts={counts.get(l.id)} />
              ))}
            </div>
            {active.length === 0 && (
              <EmptyState icon="list" title="Aucune liste en cours">
                Créez votre première liste de courses.
              </EmptyState>
            )}
            <Button block icon="plus" className="mt-4" onClick={() => setCreating('standard')}>
              Nouvelle liste
            </Button>

            <SectionTitle
              action={
                <button type="button" className="text-sm font-semibold text-brand-700" onClick={() => setCreating('template')}>
                  Créer
                </button>
              }
            >
              Modèles réutilisables
            </SectionTitle>
            {templates.length === 0 ? (
              <p className="px-1 text-sm text-slate-500">
                Un modèle (ex. « Courses de base ») permet de remplir une liste en un geste.
              </p>
            ) : (
              <div className="space-y-3">
                {templates.map((l) => (
                  <ListCard key={l.id} list={l} counts={counts.get(l.id)} />
                ))}
              </div>
            )}

            {archived.length > 0 && (
              <>
                <SectionTitle
                  action={
                    <button type="button" className="text-sm font-semibold text-brand-700" onClick={() => setShowArchived((v) => !v)}>
                      {showArchived ? 'Masquer' : `Afficher (${archived.length})`}
                    </button>
                  }
                >
                  Listes archivées
                </SectionTitle>
                {showArchived && (
                  <div className="space-y-3 opacity-80">
                    {archived.map((l) => (
                      <ListCard key={l.id} list={l} counts={counts.get(l.id)} />
                    ))}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </Page>
      <CreateListSheet open={creating !== null} kind={creating ?? 'standard'} onClose={() => setCreating(null)} />
    </>
  );
}
