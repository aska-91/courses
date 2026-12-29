import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useNavigate, useParams } from 'react-router';
import { useHousehold } from '@/app/session';
import { findOrCreateProduct } from '@/data/catalog';
import { useCategories, useList, useListItems, useStores } from '@/data/queries';
import { finalizeTrip, summarizeLines, type TripLineInput } from '@/data/trips';
import { formatMoney, parseDecimal, resolveLinePrice } from '@/domain/money';
import { formatNumber, type UnitCode } from '@/domain/units';
import { UnitSelect } from '@/features/lists/ItemSheet';
import { Icon } from '@/ui/Icon';
import {
  Button,
  Card,
  DecimalInput,
  ErrorText,
  Field,
  IconButton,
  Page,
  PageHeader,
  Select,
  Spinner,
  TextInput,
  useToast,
} from '@/ui/primitives';

interface DraftLine {
  key: string;
  listItemId: string | null;
  productId: string | null;
  name: string;
  categoryId: string | null;
  qty: string;
  unit: UnitCode;
  unitPrice: string;
  total: string;
  isPromo: boolean;
}

export function toLocalInputValue(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Dernier prix unitaire payé par produit (aide à la saisie, jamais imposé). */
function useLastUnitPrices(): Map<string, number> {
  const { db, householdId } = useHousehold();
  return (
    useLiveQuery(async () => {
      const [purchases, trips] = await Promise.all([
        db.purchases.where('household_id').equals(householdId).toArray(),
        db.shopping_trips.where('household_id').equals(householdId).toArray(),
      ]);
      const dates = new Map(trips.filter((t) => !t.deleted_at).map((t) => [t.id, t.purchased_at]));
      const best = new Map<string, { date: string; price: number }>();
      for (const p of purchases) {
        const d = dates.get(p.trip_id);
        if (!p.product_id || p.deleted_at || !d) continue;
        const unitPrice = p.unit_price ?? (p.total_price != null ? p.total_price / p.quantity : null);
        if (unitPrice == null) continue;
        const cur = best.get(p.product_id);
        if (!cur || d > cur.date) best.set(p.product_id, { date: d, price: unitPrice });
      }
      return new Map([...best].map(([k, v]) => [k, v.price]));
    }, [db, householdId]) ?? new Map()
  );
}

export function FinalizePage() {
  const { listId } = useParams();
  const { repo } = useHousehold();
  const navigate = useNavigate();
  const toast = useToast();
  const list = useList(listId);
  const items = useListItems(listId);
  const stores = useStores() ?? [];
  const categories = useCategories() ?? [];
  const lastPrices = useLastUnitPrices();

  const [lines, setLines] = useState<DraftLine[] | null>(null);
  const [storeId, setStoreId] = useState('');
  const [date, setDate] = useState(() => toLocalInputValue(new Date().toISOString()));
  const [paid, setPaid] = useState('');
  const [extra, setExtra] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Initialisation à partir des articles cochés (une seule fois).
  useEffect(() => {
    if (lines !== null || !items || !list) return;
    setStoreId(list.store_id ?? '');
    setLines(
      items
        .filter((i) => i.checked)
        .map((i) => ({
          key: i.id,
          listItemId: i.id,
          productId: i.product_id,
          name: i.name,
          categoryId: i.category_id,
          qty: formatNumber(i.quantity ?? 1),
          unit: i.unit ?? 'piece',
          unitPrice: '',
          total: '',
          isPromo: false,
        })),
    );
  }, [items, list, lines]);

  const parsedLines = useMemo(
    () =>
      (lines ?? []).map((l) => ({
        quantity: parseDecimal(l.qty) ?? 0,
        unitPrice: parseDecimal(l.unitPrice),
        totalPrice: parseDecimal(l.total),
      })),
    [lines],
  );
  const summary = summarizeLines(parsedLines);

  if (!list || !items || lines === null) return <Spinner />;

  const update = (key: string, patch: Partial<DraftLine>) =>
    setLines((ls) => ls!.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  function addExtra() {
    const name = extra.trim();
    if (!name) return;
    setLines((ls) => [
      ...ls!,
      { key: crypto.randomUUID(), listItemId: null, productId: null, name, categoryId: null, qty: '1', unit: 'piece', unitPrice: '', total: '', isPromo: false },
    ]);
    setExtra('');
  }

  const invalid = lines.some((l) => {
    const q = parseDecimal(l.qty);
    return !l.name.trim() || q == null || q <= 0 ||
      (l.unitPrice.trim() !== '' && (parseDecimal(l.unitPrice) ?? -1) < 0) ||
      (l.total.trim() !== '' && (parseDecimal(l.total) ?? -1) < 0);
  });
  const paidValue = paid.trim() === '' ? null : parseDecimal(paid);
  const paidInvalid = paid.trim() !== '' && (paidValue == null || paidValue < 0);

  async function submit() {
    if (!lines || invalid || paidInvalid || lines.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const store = stores.find((s) => s.id === storeId);
      const resolved: TripLineInput[] = [];
      for (const l of lines) {
        let productId = l.productId;
        let categoryId = l.categoryId;
        if (!productId) {
          const { product } = await findOrCreateProduct(repo, l.name, { unit: l.unit });
          productId = product.id;
          categoryId = product.category_id;
        }
        resolved.push({
          listItemId: l.listItemId,
          productId,
          name: l.name,
          categoryId,
          categoryName: categories.find((c) => c.id === categoryId)?.name ?? null,
          quantity: parseDecimal(l.qty)!,
          unit: l.unit,
          unitPrice: parseDecimal(l.unitPrice),
          totalPrice: parseDecimal(l.total),
          isPromo: l.isPromo,
        });
      }
      const kept = new Set(lines.map((l) => l.listItemId).filter(Boolean));
      const tripId = await finalizeTrip(repo, {
        listId: list!.id,
        storeId: store?.id ?? null,
        storeName: store?.name ?? null,
        purchasedAt: new Date(date).toISOString(),
        totalAmount: paidValue,
        notes: null,
        lines: resolved,
        doneItemIds: [...kept] as string[],
      });
      // Articles cochés retirés de la validation : remis « à acheter ».
      for (const i of items!.filter((i) => i.checked && !kept.has(i.id))) {
        await repo.update('list_items', i.id, { checked: false, checked_at: null, checked_by: null });
      }
      toast({ message: 'Courses enregistrées' });
      navigate(`/historique/${tripId}`, { replace: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Valider les courses" subtitle={list.name} back={`/listes/${list.id}`} />
      <Page className="pb-40">
        <p className="mb-4 text-sm text-slate-600">
          Vérifiez les quantités et indiquez les prix payés (facultatif). Les prix alimentent l’historique et les
          comparaisons ; aucun prix n’est inventé.
        </p>

        <Card className="space-y-4">
          <Field label="Enseigne">
            <Select value={storeId} onChange={(e) => setStoreId(e.target.value)}>
              <option value="">Non précisée</option>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Date et heure">
            <TextInput type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </Card>

        <h2 className="mb-2 mt-6 px-1 text-sm font-semibold uppercase tracking-wide text-slate-500">
          Articles achetés ({lines.length})
        </h2>
        <div className="space-y-3">
          {lines.map((l, idx) => {
            const p = parsedLines[idx]!;
            const r = resolveLinePrice(p.quantity, p.unitPrice, p.totalPrice);
            const last = l.productId ? lastPrices.get(l.productId) : undefined;
            return (
              <Card key={l.key} className="space-y-3 p-3">
                <div className="flex items-center gap-2">
                  <TextInput value={l.name} aria-label="Produit" onChange={(e) => update(l.key, { name: e.target.value })} className="font-medium" />
                  <IconButton
                    icon="x"
                    label={`Retirer ${l.name} (non acheté)`}
                    onClick={() => setLines((ls) => ls!.filter((x) => x.key !== l.key))}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Quantité">
                    <DecimalInput value={l.qty} onChange={(e) => update(l.key, { qty: e.target.value })} />
                  </Field>
                  <Field label="Unité">
                    <UnitSelect value={l.unit} onChange={(u) => update(l.key, { unit: u ?? 'piece' })} />
                  </Field>
                  <Field label="Prix unitaire (€)" hint={last != null ? `Dernier : ${formatMoney(last)}` : undefined}>
                    <DecimalInput
                      value={l.unitPrice}
                      placeholder={l.total && r.unitPrice != null ? formatNumber(r.unitPrice, 2) : '—'}
                      onChange={(e) => update(l.key, { unitPrice: e.target.value })}
                    />
                  </Field>
                  <Field label="Total ligne (€)">
                    <DecimalInput
                      value={l.total}
                      placeholder={l.unitPrice && r.totalPrice != null ? formatNumber(r.totalPrice, 2) : '—'}
                      onChange={(e) => update(l.key, { total: e.target.value })}
                    />
                  </Field>
                </div>
                <label className="flex min-h-10 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={l.isPromo}
                    onChange={(e) => update(l.key, { isPromo: e.target.checked })}
                    className="h-5 w-5 accent-brand-700"
                  />
                  En promotion
                </label>
              </Card>
            );
          })}
        </div>

        <div className="mt-3 flex gap-2">
          <TextInput
            value={extra}
            placeholder="Acheté hors liste…"
            onChange={(e) => setExtra(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                addExtra();
              }
            }}
          />
          <Button variant="secondary" icon="plus" onClick={addExtra} disabled={!extra.trim()}>
            Ajouter
          </Button>
        </div>

        <Card className="mt-6 space-y-3">
          <div className="flex justify-between text-sm">
            <span className="text-slate-600">Somme des lignes</span>
            <span className="font-semibold">{formatMoney(summary.total)}</span>
          </div>
          {summary.missing > 0 && (
            <p className="text-xs text-amber-700">
              {summary.missing} ligne{summary.missing > 1 ? 's' : ''} sans prix (non comptée{summary.missing > 1 ? 's' : ''}).
            </p>
          )}
          <Field label="Montant total payé (€)" hint="Facultatif : le montant du ticket, s’il diffère de la somme des lignes.">
            <DecimalInput value={paid} placeholder={summary.total ? formatNumber(summary.total, 2) : '—'} onChange={(e) => setPaid(e.target.value)} />
          </Field>
        </Card>
        <ErrorText>{error}</ErrorText>
      </Page>

      <div className="pb-safe fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white px-4 py-3">
        <div className="mx-auto max-w-2xl">
          {(invalid || paidInvalid) && <p className="mb-2 text-center text-sm text-red-600">Vérifiez les quantités et les prix saisis.</p>}
          <Button block onClick={() => void submit()} disabled={busy || invalid || paidInvalid || lines.length === 0}>
            <Icon name="check" size={20} />
            {busy ? 'Enregistrement…' : 'Enregistrer les courses'}
          </Button>
        </div>
      </div>
    </>
  );
}
