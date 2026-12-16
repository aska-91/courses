import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useHousehold } from '@/app/session';
import { useCategories, usePriceObservations, useProduct, useProductPurchases, useStores } from '@/data/queries';
import { formatMoney, parseDecimal } from '@/domain/money';
import { summarizeByStore, type PricePoint } from '@/domain/prices';
import { formatNumber, formatQuantity, unitPriceLabel, type UnitCode } from '@/domain/units';
import { UnitSelect } from '@/features/lists/ItemSheet';
import { toLocalInputValue } from '@/features/trips/FinalizePage';
import { dateFmt } from '@/features/trips/TripsPage';
import { Icon } from '@/ui/Icon';
import {
  Button,
  Card,
  DecimalInput,
  EmptyState,
  Field,
  IconButton,
  Page,
  PageHeader,
  SectionTitle,
  Select,
  Sheet,
  Spinner,
  TextInput,
  Toggle,
  useToast,
} from '@/ui/primitives';
import { normalizeSearch } from '@/domain/text';

export function ProductPage() {
  const { productId } = useParams();
  const product = useProduct(productId);
  const categories = useCategories() ?? [];
  const stores = useStores() ?? [];
  const observations = usePriceObservations(productId);
  const purchases = useProductPurchases(productId);
  const { repo } = useHousehold();
  const navigate = useNavigate();
  const toast = useToast();
  const [name, setName] = useState('');
  const [addingPrice, setAddingPrice] = useState(false);

  useEffect(() => {
    if (product) setName(product.name);
  }, [product]);

  const points = useMemo<PricePoint[]>(() => {
    const storeName = (id: string | null) => stores.find((s) => s.id === id)?.name ?? null;
    return [
      ...(observations ?? []).map((o) => ({
        storeId: o.store_id, storeName: storeName(o.store_id), date: o.observed_at, price: o.price,
        quantity: o.quantity, unit: o.unit, isPromo: o.is_promo, source: o.source,
      })),
      ...(purchases ?? [])
        .filter((p) => p.total_price != null)
        .map((p) => ({
          storeId: p.trip!.store_id, storeName: p.trip!.store_name ?? storeName(p.trip!.store_id), date: p.trip!.purchased_at,
          price: p.total_price!, quantity: p.quantity, unit: p.unit, isPromo: p.is_promo, source: 'purchase' as const,
        })),
    ];
  }, [observations, purchases, stores]);
  const summary = useMemo(() => summarizeByStore(points), [points]);

  if (product === undefined) return <Spinner />;
  if (product === null || product.deleted_at) {
    return (
      <>
        <PageHeader title="Produit introuvable" back="/produits" />
        <EmptyState icon="box" title="Ce produit n’existe plus." />
      </>
    );
  }

  const cheapest = summary[0];

  async function rename() {
    const clean = name.trim();
    if (!clean || clean === product!.name) return;
    await repo.update('products', product!.id, { name: clean, search_name: normalizeSearch(clean) });
  }

  async function remove() {
    if (!window.confirm(`Retirer « ${product!.name} » du catalogue ? L’historique des achats est conservé.`)) return;
    await repo.remove('products', product!.id);
    navigate('/produits', { replace: true });
    toast({ message: 'Produit retiré', action: { label: 'Annuler', run: () => void repo.restore('products', product!.id) } });
  }

  return (
    <>
      <PageHeader
        title={product.name}
        back="/produits"
        actions={
          <IconButton
            icon="star"
            label={product.is_favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
            className={product.is_favorite ? 'text-amber-500' : ''}
            onClick={() => void repo.update('products', product.id, { is_favorite: !product.is_favorite })}
          />
        }
      />
      <Page>
        <Card className="space-y-4">
          <Field label="Nom">
            <TextInput value={name} maxLength={120} onChange={(e) => setName(e.target.value)} onBlur={() => void rename()} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Catégorie">
              <Select value={product.category_id ?? ''} onChange={(e) => void repo.update('products', product.id, { category_id: e.target.value || null })}>
                <option value="">Sans catégorie</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Unité habituelle">
              <UnitSelect value={product.default_unit} onChange={(u) => void repo.update('products', product.id, { default_unit: u ?? 'piece' })} />
            </Field>
          </div>
        </Card>

        <SectionTitle
          action={
            <button type="button" className="text-sm font-semibold text-brand-700" onClick={() => setAddingPrice(true)}>
              + Relever un prix
            </button>
          }
        >
          Prix par enseigne
        </SectionTitle>
        {summary.length === 0 ? (
          <Card>
            <p className="text-sm text-slate-600">
              Aucun prix connu. Relevez un prix en magasin ou validez des courses avec les prix payés.
            </p>
          </Card>
        ) : (
          <Card className="p-0">
            <ul className="divide-y divide-slate-100">
              {summary.map((s) => (
                <li key={s.storeId ?? s.storeName ?? '?'} className="px-4 py-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-medium">
                      {s.storeName ?? 'Enseigne inconnue'}
                      {s === cheapest && summary.length > 1 && (
                        <span className="ml-2 rounded bg-brand-100 px-1.5 py-0.5 text-xs font-semibold text-brand-800">le moins cher</span>
                      )}
                    </span>
                    <span className="font-semibold">
                      {formatMoney(s.last.normalized)}
                      <span className="text-sm font-normal text-slate-500">{unitPriceLabel(s.last.normalizedUnit)}</span>
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    Dernier relevé le {dateFmt.format(new Date(s.last.date))} : {formatMoney(s.last.price)} pour {formatQuantity(s.last.quantity, s.last.unit)}
                    {s.last.isPromo && ' (promo)'}
                    {s.lowest.normalized < s.last.normalized &&
                      ` · plus bas observé ${formatMoney(s.lowest.normalized)}${unitPriceLabel(s.lowest.normalizedUnit)}`}
                    {` · ${s.count} relevé${s.count > 1 ? 's' : ''}`}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )}
        <p className="mt-2 px-1 text-xs text-slate-500">
          Prix ramenés au kg, au litre ou à l’unité pour comparer des formats différents. Seuls les prix réellement
          relevés ou payés sont utilisés.
        </p>

        {observations && observations.length > 0 && (
          <>
            <SectionTitle>Relevés manuels</SectionTitle>
            <Card className="p-0">
              <ul className="divide-y divide-slate-100">
                {observations.map((o) => (
                  <li key={o.id} className="flex items-center gap-2 py-1 pl-4 pr-1">
                    <div className="min-w-0 flex-1 text-sm">
                      <span className="font-medium">{formatMoney(o.price)}</span> pour {formatQuantity(o.quantity, o.unit)} ·{' '}
                      {stores.find((s) => s.id === o.store_id)?.name ?? '?'} · {dateFmt.format(new Date(o.observed_at))}
                      {o.is_promo && ' · promo'}
                    </div>
                    <IconButton icon="trash" label="Supprimer ce relevé" onClick={() => void repo.remove('price_observations', o.id)} />
                  </li>
                ))}
              </ul>
            </Card>
          </>
        )}

        <SectionTitle>Derniers achats</SectionTitle>
        {purchases && purchases.length > 0 ? (
          <Card className="p-0">
            <ul className="divide-y divide-slate-100">
              {purchases.slice(0, 10).map((p) => (
                <li key={p.id}>
                  <button type="button" onClick={() => navigate(`/historique/${p.trip_id}`)} className="flex w-full items-center gap-2 px-4 py-2 text-left text-sm active:bg-slate-50">
                    <span className="flex-1">
                      {dateFmt.format(new Date(p.trip!.purchased_at))} · {p.trip!.store_name ?? '—'} · {formatQuantity(p.quantity, p.unit)}
                    </span>
                    <span className="font-medium">{formatMoney(p.total_price)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        ) : (
          <p className="px-1 text-sm text-slate-500">Pas encore acheté.</p>
        )}

        <Card className="mt-6">
          <Toggle
            checked={!product.suggestions_disabled}
            onChange={(v) => void repo.update('products', product.id, { suggestions_disabled: !v })}
            label="Suggestions de renouvellement"
            description="Proposer ce produit quand il est probablement temps d’en racheter (bientôt disponible)."
          />
        </Card>

        <Button variant="ghost" icon="trash" className="mt-4 w-full text-red-600" onClick={() => void remove()}>
          Retirer du catalogue
        </Button>
      </Page>
      <PriceSheet open={addingPrice} onClose={() => setAddingPrice(false)} productId={product.id} defaultUnit={product.default_unit} />
    </>
  );
}

function PriceSheet({ open, onClose, productId, defaultUnit }: { open: boolean; onClose: () => void; productId: string; defaultUnit: UnitCode }) {
  const { repo } = useHousehold();
  const stores = useStores() ?? [];
  const toast = useToast();
  const [storeId, setStoreId] = useState('');
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState('1');
  const [unit, setUnit] = useState<UnitCode>(defaultUnit);
  const [promo, setPromo] = useState(false);
  const [date, setDate] = useState(() => toLocalInputValue(new Date().toISOString()));

  useEffect(() => {
    if (open) {
      setPrice('');
      setPromo(false);
      setUnit(defaultUnit);
      setQty('1');
      setDate(toLocalInputValue(new Date().toISOString()));
    }
  }, [open, defaultUnit]);

  const p = parseDecimal(price);
  const q = parseDecimal(qty);
  const valid = storeId && p != null && p >= 0 && q != null && q > 0 && date;

  async function save() {
    if (!valid) return;
    await repo.insert('price_observations', {
      product_id: productId, variant_id: null, store_id: storeId, store_location_id: null,
      observed_at: new Date(date).toISOString(), price: p!, quantity: q!, unit, is_promo: promo, source: 'manual', notes: null,
    });
    toast({ message: 'Prix enregistré' });
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title="Relever un prix" footer={<Button block disabled={!valid} onClick={() => void save()}>Enregistrer</Button>}>
      <div className="space-y-4">
        <Field label="Enseigne">
          <Select value={storeId} onChange={(e) => setStoreId(e.target.value)}>
            <option value="">Choisir…</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Prix affiché (€)">
          <DecimalInput autoFocus value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Pour une quantité de">
            <DecimalInput value={qty} onChange={(e) => setQty(e.target.value)} />
          </Field>
          <Field label="Unité">
            <UnitSelect value={unit} onChange={(u) => setUnit(u ?? 'piece')} />
          </Field>
        </div>
        {p != null && q != null && q > 0 && (
          <p className="text-sm text-slate-500">
            <Icon name="tag" size={14} className="mr-1 inline" />
            {formatMoney(p)} pour {formatQuantity(q, unit)}
            {q !== 1 ? ` (${formatNumber(p / q, 4)} € par ${unit === 'piece' ? 'pièce' : unit})` : ''}
          </p>
        )}
        <Field label="Date du relevé">
          <TextInput type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <label className="flex min-h-10 items-center gap-2">
          <input type="checkbox" checked={promo} onChange={(e) => setPromo(e.target.checked)} className="h-5 w-5 accent-brand-700" />
          Prix promotionnel
        </label>
      </div>
    </Sheet>
  );
}
