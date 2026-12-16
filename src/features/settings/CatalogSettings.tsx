import { useState, type FormEvent } from 'react';
import { useHousehold } from '@/app/session';
import { useCategories, useStores } from '@/data/queries';
import type { Category, Store } from '@/data/types';
import { Button, Card, IconButton, Page, PageHeader, Spinner, TextInput, useToast } from '@/ui/primitives';

type Entity = 'categories' | 'stores';

/** Gestion d'une liste ordonnée (catégories ou enseignes) : ajout, renommage, ordre, suppression. */
function OrderedEditor<T extends Category | Store>({ table, rows, withIcon }: { table: Entity; rows: T[]; withIcon?: boolean }) {
  const { repo } = useHousehold();
  const toast = useToast();
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');

  async function add(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const position = rows.reduce((m, r) => Math.max(m, r.position), 0) + 10;
    if (table === 'categories') {
      await repo.insert('categories', { name: name.trim(), icon: icon.trim() || null, color: null, position });
    } else {
      await repo.insert('stores', { name: name.trim(), color: null, position });
    }
    setName('');
    setIcon('');
  }

  async function move(index: number, delta: -1 | 1) {
    const other = rows[index + delta];
    const row = rows[index];
    if (!other || !row) return;
    // Échange de positions ; positions distinctes garanties par renumérotation.
    const renumbered = rows.map((r, i) => ({ r, pos: (i + 1) * 10 }));
    for (const { r, pos } of renumbered) {
      const target = r.id === row.id ? (index + delta + 1) * 10 : r.id === other.id ? (index + 1) * 10 : pos;
      if (target !== r.position) await repo.update(table, r.id, { position: target });
    }
  }

  async function remove(row: T) {
    await repo.remove(table, row.id);
    toast({
      message: `« ${row.name} » supprimée`,
      action: { label: 'Annuler', run: () => void repo.restore(table, row.id) },
    });
  }

  return (
    <>
      <Card className="p-0">
        <ul className="divide-y divide-slate-100">
          {rows.map((r, i) => (
            <li key={r.id} className="flex min-h-14 items-center gap-1 pl-4 pr-1">
              {editing === r.id ? (
                <form
                  className="flex flex-1 gap-2 py-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (draft.trim()) await repo.update(table, r.id, { name: draft.trim() });
                    setEditing(null);
                  }}
                >
                  <TextInput autoFocus value={draft} maxLength={60} onChange={(e) => setDraft(e.target.value)} />
                  <Button type="submit" variant="secondary">OK</Button>
                </form>
              ) : (
                <>
                  <button
                    type="button"
                    className="flex-1 py-3 text-left"
                    onClick={() => {
                      setEditing(r.id);
                      setDraft(r.name);
                    }}
                  >
                    {'icon' in r && r.icon ? `${r.icon} ` : ''}
                    {r.name}
                  </button>
                  <IconButton icon="chevronUp" label={`Monter ${r.name}`} disabled={i === 0} onClick={() => void move(i, -1)} />
                  <IconButton icon="chevronDown" label={`Descendre ${r.name}`} disabled={i === rows.length - 1} onClick={() => void move(i, 1)} />
                  <IconButton icon="trash" label={`Supprimer ${r.name}`} onClick={() => void remove(r)} />
                </>
              )}
            </li>
          ))}
        </ul>
      </Card>
      <form onSubmit={add} className="mt-4 flex gap-2">
        {withIcon && (
          <TextInput value={icon} maxLength={4} placeholder="🙂" aria-label="Icône (émoji)" className="w-16 text-center" onChange={(e) => setIcon(e.target.value)} />
        )}
        <TextInput value={name} maxLength={60} placeholder={table === 'categories' ? 'Nouvelle catégorie' : 'Nouvelle enseigne'} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" icon="plus" disabled={!name.trim()} aria-label="Ajouter" />
      </form>
    </>
  );
}

export function CategoriesPage() {
  const categories = useCategories();
  return (
    <>
      <PageHeader title="Catégories" back="/reglages" />
      <Page>
        <p className="mb-4 text-sm text-slate-600">
          L’ordre des catégories est celui des listes et du mode courses : rangez-les dans l’ordre des rayons de votre magasin.
        </p>
        {categories ? <OrderedEditor table="categories" rows={categories} withIcon /> : <Spinner />}
      </Page>
    </>
  );
}

export function StoresPage() {
  const stores = useStores();
  return (
    <>
      <PageHeader title="Enseignes" back="/reglages" />
      <Page>
        <p className="mb-4 text-sm text-slate-600">Les enseignes servent à l’historique et à la comparaison des prix.</p>
        {stores ? <OrderedEditor table="stores" rows={stores} /> : <Spinner />}
      </Page>
    </>
  );
}
