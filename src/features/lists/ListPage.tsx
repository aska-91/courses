import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useHousehold } from '@/app/session';
import { SyncBadge } from '@/app/Layout';
import { copyItemsToList } from '@/data/catalog';
import { nowIso } from '@/data/repo';
import { useCategories, useListItems, useList, useLists, useMembers, useStores } from '@/data/queries';
import type { ListItem } from '@/data/types';
import { Icon } from '@/ui/Icon';
import {
  Button,
  EmptyState,
  Field,
  IconButton,
  Page,
  PageHeader,
  Select,
  Sheet,
  Spinner,
  TextInput,
  useToast,
} from '@/ui/primitives';
import { groupItems, type GroupMode } from './grouping';
import { ItemRow } from './ItemRow';
import { ItemSheet } from './ItemSheet';
import { QuickAdd } from './QuickAdd';

export function useGroupMode(): [GroupMode, (m: GroupMode) => void] {
  const [mode, setMode] = useState<GroupMode>(() => (localStorage.getItem('courses.groupMode') as GroupMode) || 'category');
  return [
    mode,
    (m) => {
      localStorage.setItem('courses.groupMode', m);
      setMode(m);
    },
  ];
}

export function useToggleItem() {
  const { repo, userId } = useHousehold();
  return (item: ListItem) =>
    repo.update('list_items', item.id, {
      checked: !item.checked,
      checked_at: item.checked ? null : nowIso(),
      checked_by: item.checked ? null : userId,
    });
}

export function ListPage() {
  const { listId } = useParams();
  const list = useList(listId);
  const items = useListItems(listId);
  const categories = useCategories() ?? [];
  const stores = useStores() ?? [];
  const members = useMembers();
  const toggle = useToggleItem();
  const [groupMode, setGroupMode] = useGroupMode();
  const [editing, setEditing] = useState<ListItem | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showChecked, setShowChecked] = useState(true);

  const remaining = useMemo(() => items?.filter((i) => !i.checked) ?? [], [items]);
  const checked = useMemo(
    () => (items?.filter((i) => i.checked) ?? []).sort((a, b) => (b.checked_at ?? '').localeCompare(a.checked_at ?? '')),
    [items],
  );
  const groups = useMemo(() => groupItems(remaining, categories, stores, groupMode), [remaining, categories, stores, groupMode]);
  const memberName = (id: string | null) => members.find((m) => m.user_id === id)?.display_name;

  if (list === undefined || items === undefined) return <Spinner />;
  if (list === null || list.deleted_at) {
    return (
      <>
        <PageHeader title="Liste introuvable" back="/listes" />
        <EmptyState icon="list" title="Cette liste n’existe plus." />
      </>
    );
  }

  const isTemplate = list.kind === 'template';

  return (
    <>
      <PageHeader
        title={list.name}
        subtitle={
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate">
              {isTemplate ? 'Modèle' : `${remaining.length} à acheter${checked.length ? ` · ${checked.length} au panier` : ''}`}
            </span>
            <SyncBadge />
          </span>
        }
        back="/listes"
        actions={
          <>
            {!isTemplate && items.length > 0 && (
              <Link
                to={`/listes/${list.id}/magasin`}
                aria-label="Mode courses"
                title="Mode courses (en magasin)"
                className="inline-flex h-11 items-center gap-1 rounded-full bg-brand-700 px-3 text-sm font-semibold text-white active:bg-brand-800"
              >
                <Icon name="cart" size={20} />
                <span className="hidden min-[400px]:inline">Magasin</span>
              </Link>
            )}
            <IconButton icon="more" label="Options de la liste" onClick={() => setMenuOpen(true)} />
          </>
        }
      />
      <Page className="pb-44">
        {items.length === 0 && (
          <EmptyState icon="plus" title="Liste vide">
            Ajoutez des produits avec la barre en bas de l’écran.
          </EmptyState>
        )}

        {groups.map((g) => (
          <section key={g.key} className="mb-3">
            <h2 className="sticky top-14 z-10 bg-surface/95 px-1 py-1.5 text-sm font-semibold text-slate-600 backdrop-blur">
              {g.icon ? `${g.icon} ` : ''}
              {g.title}
              <span className="ml-1 font-normal text-slate-400">{g.items.length}</span>
            </h2>
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
              {g.items.map((item) => (
                <li key={item.id}>
                  <ItemRow item={item} onToggle={() => void toggle(item)} onOpen={() => setEditing(item)} />
                </li>
              ))}
            </ul>
          </section>
        ))}

        {checked.length > 0 && (
          <section className="mt-6">
            <div className="flex items-center justify-between px-1 py-1.5">
              <button
                type="button"
                className="flex items-center gap-1 text-sm font-semibold text-slate-600"
                onClick={() => setShowChecked((v) => !v)}
                aria-expanded={showChecked}
              >
                <Icon name={showChecked ? 'chevronDown' : 'chevronRight'} size={18} />
                Dans le panier ({checked.length})
              </button>
            </div>
            {showChecked && (
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white/70 ring-1 ring-slate-200/70">
                {checked.map((item) => (
                  <li key={item.id}>
                    <ItemRow
                      item={item}
                      memberName={memberName(item.checked_by)}
                      onToggle={() => void toggle(item)}
                      onOpen={() => setEditing(item)}
                    />
                  </li>
                ))}
              </ul>
            )}
            {!isTemplate && (
              <Link
                to={`/listes/${list.id}/valider`}
                className="mt-4 flex min-h-12 items-center justify-center gap-2 rounded-xl bg-brand-700 font-semibold text-white active:bg-brand-800"
              >
                <Icon name="check" size={20} /> Valider les courses ({checked.length})
              </Link>
            )}
          </section>
        )}
      </Page>

      <QuickAdd listId={list.id} items={items} />
      <ItemSheet item={editing} onClose={() => setEditing(null)} />
      <ListOptionsSheet open={menuOpen} onClose={() => setMenuOpen(false)} listId={list.id} groupMode={groupMode} setGroupMode={setGroupMode} />
    </>
  );
}

function ListOptionsSheet({
  open,
  onClose,
  listId,
  groupMode,
  setGroupMode,
}: {
  open: boolean;
  onClose: () => void;
  listId: string;
  groupMode: GroupMode;
  setGroupMode: (m: GroupMode) => void;
}) {
  const { repo, db } = useHousehold();
  const list = useList(listId);
  const lists = useLists() ?? [];
  const stores = useStores() ?? [];
  const items = useListItems(listId) ?? [];
  const navigate = useNavigate();
  const toast = useToast();
  const [name, setName] = useState<string | null>(null);
  const [source, setSource] = useState('');

  if (!list) return null;
  const others = lists.filter((l) => l.id !== listId && !l.archived_at);

  async function fillFrom(sourceId: string) {
    const src = (await db.list_items.where('list_id').equals(sourceId).toArray()).filter((i) => !i.deleted_at);
    const n = await copyItemsToList(repo, listId, src);
    toast({ message: n ? `${n} article${n > 1 ? 's' : ''} ajouté${n > 1 ? 's' : ''}` : 'Tous les articles étaient déjà présents' });
    setSource('');
    onClose();
  }

  async function duplicate() {
    const copy = await repo.insert('shopping_lists', {
      name: `${list!.name} (copie)`,
      notes: list!.notes,
      store_id: list!.store_id,
      kind: 'standard',
      position: 0,
      archived_at: null,
    });
    await copyItemsToList(repo, copy.id, items);
    onClose();
    navigate(`/listes/${copy.id}`);
  }

  async function remove() {
    if (!window.confirm(`Supprimer la liste « ${list!.name} » ? L’historique des courses est conservé.`)) return;
    await repo.remove('shopping_lists', listId);
    onClose();
    navigate('/listes');
    toast({ message: 'Liste supprimée', action: { label: 'Annuler', run: () => void repo.restore('shopping_lists', listId) } });
  }

  return (
    <Sheet open={open} onClose={onClose} title="Options de la liste">
      <div className="space-y-5">
        <Field label="Nom de la liste">
          <div className="flex gap-2">
            <TextInput value={name ?? list.name} maxLength={80} onChange={(e) => setName(e.target.value)} />
            <Button
              variant="secondary"
              disabled={!name?.trim() || name.trim() === list.name}
              onClick={() => void repo.update('shopping_lists', listId, { name: name!.trim() }).then(() => setName(null))}
            >
              OK
            </Button>
          </div>
        </Field>

        <Field label="Enseigne habituelle">
          <Select value={list.store_id ?? ''} onChange={(e) => void repo.update('shopping_lists', listId, { store_id: e.target.value || null })}>
            <option value="">Aucune</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Regrouper les articles par">
          <div className="grid grid-cols-2 gap-2">
            {(['category', 'store'] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={groupMode === m}
                onClick={() => setGroupMode(m)}
                className={`min-h-11 rounded-xl text-sm font-medium ring-1 ${groupMode === m ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white ring-slate-300'}`}
              >
                {m === 'category' ? 'Catégorie (rayon)' : 'Enseigne'}
              </button>
            ))}
          </div>
        </Field>

        {others.length > 0 && (
          <Field label="Ajouter les articles d’une autre liste ou d’un modèle">
            <div className="flex gap-2">
              <Select value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="">Choisir…</option>
                {others.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.kind === 'template' ? 'Modèle : ' : ''}
                    {l.name}
                  </option>
                ))}
              </Select>
              <Button variant="secondary" disabled={!source} onClick={() => void fillFrom(source)}>
                Ajouter
              </Button>
            </div>
          </Field>
        )}

        <div className="grid gap-2">
          <Button variant="secondary" icon="copy" onClick={() => void duplicate()}>
            Dupliquer la liste
          </Button>
          <Button
            variant="secondary"
            icon={list.kind === 'template' ? 'list' : 'copy'}
            onClick={() => void repo.update('shopping_lists', listId, { kind: list.kind === 'template' ? 'standard' : 'template' }).then(onClose)}
          >
            {list.kind === 'template' ? 'Transformer en liste normale' : 'Transformer en modèle'}
          </Button>
          <Button
            variant="secondary"
            onClick={() => void repo.update('shopping_lists', listId, { archived_at: list.archived_at ? null : nowIso() }).then(onClose)}
          >
            {list.archived_at ? 'Désarchiver' : 'Archiver la liste'}
          </Button>
          <Button variant="ghost" className="text-red-600" icon="trash" onClick={() => void remove()}>
            Supprimer la liste
          </Button>
        </div>
      </div>
    </Sheet>
  );
}
