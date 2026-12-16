import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { useHousehold } from '@/app/session';
import { SyncBadge } from '@/app/Layout';
import { findOrCreateProduct, findSimilarProduct } from '@/data/catalog';
import { useCategories, useProducts } from '@/data/queries';
import { matchScore } from '@/domain/text';
import { Icon } from '@/ui/Icon';
import { Button, cx, EmptyState, Field, Page, PageHeader, Sheet, Spinner, TextInput } from '@/ui/primitives';

export function ProductsPage() {
  const products = useProducts();
  const categories = useCategories() ?? [];
  const [query, setQuery] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [creating, setCreating] = useState(false);

  const groups = useMemo(() => {
    let list = products ?? [];
    if (favoritesOnly) list = list.filter((p) => p.is_favorite);
    if (query.trim()) {
      return [{ id: 'search', title: 'Résultats', items: list.filter((p) => matchScore(p.name, query) > 0).sort((a, b) => matchScore(b.name, query) - matchScore(a.name, query)) }];
    }
    const byCat = categories.map((c) => ({ id: c.id, title: `${c.icon ?? ''} ${c.name}`.trim(), items: list.filter((p) => p.category_id === c.id) }));
    const known = new Set(categories.map((c) => c.id));
    byCat.push({ id: 'none', title: 'Sans catégorie', items: list.filter((p) => !p.category_id || !known.has(p.category_id)) });
    return byCat.filter((g) => g.items.length);
  }, [products, categories, query, favoritesOnly]);

  return (
    <>
      <PageHeader title="Produits" subtitle={products ? `${products.length} au catalogue du foyer` : undefined} actions={<SyncBadge />} />
      <Page>
        <div className="sticky top-14 z-10 -mx-4 bg-surface/95 px-4 pb-2 pt-1 backdrop-blur">
          <div className="relative">
            <Icon name="search" size={20} className="pointer-events-none absolute left-3 top-3.5 text-slate-400" />
            <TextInput type="search" value={query} placeholder="Rechercher un produit" onChange={(e) => setQuery(e.target.value)} className="pl-10" />
          </div>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              aria-pressed={favoritesOnly}
              onClick={() => setFavoritesOnly((v) => !v)}
              className={cx('inline-flex min-h-9 items-center gap-1 rounded-full px-3 text-sm font-medium ring-1', favoritesOnly ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white ring-slate-300')}
            >
              <Icon name="star" size={16} /> Favoris
            </button>
            <Button variant="ghost" icon="plus" className="ml-auto min-h-9" onClick={() => setCreating(true)}>
              Nouveau
            </Button>
          </div>
        </div>

        {!products ? (
          <Spinner />
        ) : groups.length === 0 ? (
          <EmptyState icon="box" title={query || favoritesOnly ? 'Aucun produit trouvé' : 'Catalogue vide'}>
            {!query && !favoritesOnly && 'Les produits ajoutés à vos listes rejoignent automatiquement le catalogue.'}
          </EmptyState>
        ) : (
          groups.map((g) => (
            <section key={g.id} className="mt-3">
              <h2 className="px-1 py-1.5 text-sm font-semibold text-slate-600">{g.title}</h2>
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
                {g.items.map((p) => (
                  <li key={p.id}>
                    <Link to={`/produits/${p.id}`} className="flex min-h-12 items-center gap-2 px-4 py-2 active:bg-slate-50">
                      <span className="flex-1 truncate">{p.name}</span>
                      {p.is_favorite && <Icon name="star" size={16} className="text-amber-500" />}
                      <Icon name="chevronRight" size={18} className="text-slate-400" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </Page>
      <NewProductSheet open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

function NewProductSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { repo } = useHousehold();
  const products = useProducts() ?? [];
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const similar = name.trim() ? findSimilarProduct(products, name) : undefined;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    const { product } = await findOrCreateProduct(repo, name);
    setName('');
    onClose();
    navigate(`/produits/${product.id}`);
  }
  return (
    <Sheet open={open} onClose={onClose} title="Nouveau produit">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nom du produit générique" hint="Ex. « Lait demi-écrémé ». Les marques et formats se précisent ensuite.">
          <TextInput autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        </Field>
        {similar && (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800">
            « {similar.name} » existe déjà : il sera ouvert au lieu de créer un doublon.
          </p>
        )}
        <Button type="submit" block disabled={!name.trim()}>
          {similar ? 'Ouvrir le produit existant' : 'Créer'}
        </Button>
      </form>
    </Sheet>
  );
}
