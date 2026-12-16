import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useHousehold } from '@/app/session';
import { copyItemsToList, findOrCreateProduct } from '@/data/catalog';
import { useLists, useMembers, useStores, useTrip, useTripPurchases } from '@/data/queries';
import type { Purchase } from '@/data/types';
import { formatMoney, parseDecimal, resolveLinePrice, sumMoney } from '@/domain/money';
import { formatNumber, formatQuantity, type UnitCode } from '@/domain/units';
import { UnitSelect } from '@/features/lists/ItemSheet';
import {
  Button,
  Card,
  DecimalInput,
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
import { toLocalInputValue } from './FinalizePage';
import { dateTimeFmt } from './TripsPage';

export function TripPage() {
  const { tripId } = useParams();
  const trip = useTrip(tripId);
  const purchases = useTripPurchases(tripId);
  const members = useMembers();
  const { repo } = useHousehold();
  const navigate = useNavigate();
  const toast = useToast();
  const [editing, setEditing] = useState<Purchase | 'new' | null>(null);
  const [editTrip, setEditTrip] = useState(false);
  const [reuse, setReuse] = useState(false);

  if (trip === undefined || purchases === undefined) return <Spinner />;
  if (trip === null || trip.deleted_at) {
    return (
      <>
        <PageHeader title="Course introuvable" back="/historique" />
        <EmptyState icon="clock" title="Cette course n’existe plus." />
      </>
    );
  }
  const linesTotal = sumMoney(purchases.map((p) => p.total_price));
  const missing = purchases.filter((p) => p.total_price == null).length;
  const shopper = members.find((m) => m.user_id === trip.shopper_id)?.display_name;

  async function removeTrip() {
    if (!window.confirm('Supprimer cette course de l’historique ?')) return;
    await repo.remove('shopping_trips', trip!.id);
    navigate('/historique', { replace: true });
    toast({ message: 'Course supprimée', action: { label: 'Annuler', run: () => void repo.restore('shopping_trips', trip!.id) } });
  }

  return (
    <>
      <PageHeader
        title={trip.store_name ?? 'Course'}
        subtitle={dateTimeFmt.format(new Date(trip.purchased_at))}
        back="/historique"
        actions={<IconButton icon="edit" label="Modifier la course" onClick={() => setEditTrip(true)} />}
      />
      <Page>
        <Card>
          <div className="flex items-baseline justify-between">
            <span className="text-slate-600">Montant payé</span>
            <span className="text-2xl font-bold">{formatMoney(trip.total_amount)}</span>
          </div>
          <div className="mt-2 space-y-1 text-sm text-slate-500">
            <div>
              {purchases.length} article{purchases.length > 1 ? 's' : ''} · somme des lignes {formatMoney(linesTotal)}
              {missing > 0 && ` (${missing} sans prix)`}
            </div>
            {shopper && <div>Courses faites par {shopper}</div>}
          </div>
        </Card>

        <ul className="mt-4 divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
          {purchases.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => setEditing(p)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left active:bg-slate-50">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">
                    {p.product_name}
                    {p.is_promo && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-800">promo</span>}
                  </div>
                  <div className="text-sm text-slate-500">
                    {formatQuantity(p.quantity, p.unit)}
                    {p.unit_price != null && ` · ${formatMoney(p.unit_price)} l’unité`}
                  </div>
                </div>
                <span className="font-semibold">{formatMoney(p.total_price)}</span>
              </button>
            </li>
          ))}
        </ul>

        <div className="mt-4 grid gap-2">
          <Button variant="secondary" icon="plus" onClick={() => setEditing('new')}>
            Ajouter un article
          </Button>
          <Button variant="secondary" icon="copy" onClick={() => setReuse(true)}>
            Racheter ces articles (ajouter à une liste)
          </Button>
          <Button variant="ghost" icon="trash" className="text-red-600" onClick={() => void removeTrip()}>
            Supprimer cette course
          </Button>
        </div>
      </Page>

      {editing && <PurchaseSheet tripId={trip.id} purchase={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      <TripEditSheet open={editTrip} onClose={() => setEditTrip(false)} tripId={trip.id} />
      <ReuseSheet open={reuse} onClose={() => setReuse(false)} purchases={purchases} />
    </>
  );
}

function PurchaseSheet({ tripId, purchase, onClose }: { tripId: string; purchase: Purchase | null; onClose: () => void }) {
  const { repo, db } = useHousehold();
  const [name, setName] = useState(purchase?.product_name ?? '');
  const [qty, setQty] = useState(formatNumber(purchase?.quantity ?? 1));
  const [unit, setUnit] = useState<UnitCode>(purchase?.unit ?? 'piece');
  const [unitPrice, setUnitPrice] = useState(purchase?.unit_price != null ? formatNumber(purchase.unit_price, 4) : '');
  const [total, setTotal] = useState(purchase?.total_price != null ? formatNumber(purchase.total_price, 2) : '');
  const [promo, setPromo] = useState(purchase?.is_promo ?? false);

  const q = parseDecimal(qty);
  const up = unitPrice.trim() ? parseDecimal(unitPrice) : null;
  const tp = total.trim() ? parseDecimal(total) : null;
  const valid =
    name.trim() && q != null && q > 0 && (unitPrice.trim() === '' || (up != null && up >= 0)) && (total.trim() === '' || (tp != null && tp >= 0));

  async function save() {
    if (!valid) return;
    const r = resolveLinePrice(q!, up, tp);
    if (purchase) {
      await repo.update('purchases', purchase.id, {
        product_name: name.trim(), quantity: q!, unit, unit_price: r.unitPrice, total_price: r.totalPrice, is_promo: promo,
      });
    } else {
      const existing = await db.purchases.where('trip_id').equals(tripId).toArray();
      const { product } = await findOrCreateProduct(repo, name, { unit });
      const category = product.category_id ? await db.categories.get(product.category_id) : undefined;
      await repo.insert('purchases', {
        trip_id: tripId, list_item_id: null, product_id: product.id, variant_id: null, product_name: name.trim(),
        category_id: product.category_id, category_name: category?.name ?? null, quantity: q!, unit,
        unit_price: r.unitPrice, total_price: r.totalPrice, is_promo: promo, promo_note: null,
        position: existing.length,
      });
    }
    onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={purchase ? 'Corriger l’achat' : 'Ajouter un achat'}
      footer={
        <div className="flex gap-3">
          {purchase && (
            <Button
              variant="secondary"
              icon="trash"
              aria-label="Supprimer l’achat"
              onClick={() => void repo.remove('purchases', purchase.id).then(onClose)}
            />
          )}
          <Button block disabled={!valid} onClick={() => void save()}>
            Enregistrer
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field label="Produit">
          <TextInput value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Quantité">
            <DecimalInput value={qty} onChange={(e) => setQty(e.target.value)} />
          </Field>
          <Field label="Unité">
            <UnitSelect value={unit} onChange={(u) => setUnit(u ?? 'piece')} />
          </Field>
          <Field label="Prix unitaire (€)">
            <DecimalInput value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} />
          </Field>
          <Field label="Total (€)">
            <DecimalInput value={total} onChange={(e) => setTotal(e.target.value)} />
          </Field>
        </div>
        <label className="flex min-h-10 items-center gap-2">
          <input type="checkbox" checked={promo} onChange={(e) => setPromo(e.target.checked)} className="h-5 w-5 accent-brand-700" />
          En promotion
        </label>
      </div>
    </Sheet>
  );
}

function TripEditSheet({ open, onClose, tripId }: { open: boolean; onClose: () => void; tripId: string }) {
  const { repo } = useHousehold();
  const trip = useTrip(tripId);
  const stores = useStores() ?? [];
  const [storeId, setStoreId] = useState('');
  const [date, setDate] = useState('');
  const [paid, setPaid] = useState('');
  useEffect(() => {
    if (!open || !trip) return;
    setStoreId(trip.store_id ?? '');
    setDate(toLocalInputValue(trip.purchased_at));
    setPaid(trip.total_amount != null ? formatNumber(trip.total_amount, 2) : '');
  }, [open, trip]);
  const paidValue = paid.trim() === '' ? null : parseDecimal(paid);
  const valid = date && (paid.trim() === '' || (paidValue != null && paidValue >= 0));

  async function save() {
    if (!trip || !valid) return;
    const store = stores.find((s) => s.id === storeId);
    await repo.update('shopping_trips', trip.id, {
      store_id: store?.id ?? null,
      store_name: store?.name ?? (storeId ? trip.store_name : null),
      purchased_at: new Date(date).toISOString(),
      total_amount: paidValue,
    });
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title="Modifier la course" footer={<Button block disabled={!valid} onClick={() => void save()}>Enregistrer</Button>}>
      <div className="space-y-4">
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
        <Field label="Montant payé (€)">
          <DecimalInput value={paid} onChange={(e) => setPaid(e.target.value)} />
        </Field>
      </div>
    </Sheet>
  );
}

function ReuseSheet({ open, onClose, purchases }: { open: boolean; onClose: () => void; purchases: Purchase[] }) {
  const { repo } = useHousehold();
  const lists = (useLists() ?? []).filter((l) => !l.archived_at && l.kind === 'standard');
  const navigate = useNavigate();
  const toast = useToast();
  const [target, setTarget] = useState('');

  async function run() {
    const listId = target || lists[0]?.id;
    if (!listId) return;
    const n = await copyItemsToList(
      repo,
      listId,
      purchases.map((p) => ({
        name: p.product_name, product_id: p.product_id, category_id: p.category_id,
        quantity: p.quantity, unit: p.unit, note: null, priority: 0,
      })),
    );
    onClose();
    toast({ message: `${n} article${n > 1 ? 's' : ''} ajouté${n > 1 ? 's' : ''} à la liste` });
    navigate(`/listes/${listId}`);
  }

  return (
    <Sheet open={open} onClose={onClose} title="Racheter ces articles">
      {lists.length === 0 ? (
        <p className="text-slate-600">Créez d’abord une liste de courses.</p>
      ) : (
        <div className="space-y-4">
          <Field label="Ajouter à la liste">
            <Select value={target || lists[0]!.id} onChange={(e) => setTarget(e.target.value)}>
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
          <Button block onClick={() => void run()}>
            Ajouter {purchases.length} article{purchases.length > 1 ? 's' : ''}
          </Button>
        </div>
      )}
    </Sheet>
  );
}
