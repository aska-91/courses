import { useEffect, useState } from 'react';
import { useHousehold } from '@/app/session';
import { useCategories, useStores } from '@/data/queries';
import type { ListItem } from '@/data/types';
import { parseDecimal } from '@/domain/money';
import { formatNumber, UNIT_CODES, UNITS, type UnitCode } from '@/domain/units';
import { Button, DecimalInput, Field, Select, Sheet, TextArea, TextInput, useToast } from '@/ui/primitives';

export const PRIORITY_LABELS = ['Normale', 'Importante', 'Urgente'] as const;

export function UnitSelect({ value, onChange, allowEmpty }: { value: UnitCode | null; onChange: (u: UnitCode | null) => void; allowEmpty?: boolean }) {
  return (
    <Select value={value ?? ''} onChange={(e) => onChange((e.target.value || null) as UnitCode | null)}>
      {allowEmpty && <option value="">—</option>}
      {UNIT_CODES.map((u) => (
        <option key={u} value={u}>
          {UNITS[u].singular}
        </option>
      ))}
    </Select>
  );
}

/** Modification détaillée d'un article de liste. */
export function ItemSheet({ item, onClose }: { item: ListItem | null; onClose: () => void }) {
  const { repo } = useHousehold();
  const categories = useCategories() ?? [];
  const stores = useStores() ?? [];
  const toast = useToast();
  const [name, setName] = useState('');
  const [qty, setQty] = useState('');
  const [unit, setUnit] = useState<UnitCode | null>(null);
  const [categoryId, setCategoryId] = useState('');
  const [storeId, setStoreId] = useState('');
  const [priority, setPriority] = useState(0);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!item) return;
    setName(item.name);
    setQty(item.quantity != null ? formatNumber(item.quantity) : '');
    setUnit(item.unit);
    setCategoryId(item.category_id ?? '');
    setStoreId(item.store_id ?? '');
    setPriority(item.priority);
    setNote(item.note ?? '');
  }, [item]);

  if (!item) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;

  const quantity = parseDecimal(qty);
  const valid = name.trim().length > 0 && (qty.trim() === '' || (quantity != null && quantity > 0));

  async function save() {
    if (!item || !valid) return;
    await repo.update('list_items', item.id, {
      name: name.trim(),
      quantity: qty.trim() === '' ? null : quantity,
      unit: qty.trim() === '' ? unit : (unit ?? 'piece'),
      category_id: categoryId || null,
      store_id: storeId || null,
      priority,
      note: note.trim() || null,
    });
    // La catégorie choisie devient celle du produit pour les prochaines fois.
    if (item.product_id && (categoryId || null) !== item.category_id) {
      await repo.update('products', item.product_id, { category_id: categoryId || null });
    }
    onClose();
  }

  async function remove() {
    if (!item) return;
    const id = item.id;
    await repo.remove('list_items', id);
    onClose();
    toast({ message: `« ${item.name} » retiré de la liste`, action: { label: 'Annuler', run: () => void repo.restore('list_items', id) } });
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="Modifier l’article"
      footer={
        <div className="flex gap-3">
          <Button variant="secondary" icon="trash" onClick={remove} aria-label="Supprimer l’article" />
          <Button block onClick={save} disabled={!valid}>
            Enregistrer
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field label="Produit">
          <TextInput value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Quantité">
            <DecimalInput value={qty} placeholder="—" onChange={(e) => setQty(e.target.value)} />
          </Field>
          <Field label="Unité">
            <UnitSelect value={unit} onChange={setUnit} allowEmpty />
          </Field>
        </div>
        <Field label="Catégorie">
          <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Sans catégorie</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.icon ? `${c.icon} ` : ''}
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Enseigne">
          <Select value={storeId} onChange={(e) => setStoreId(e.target.value)}>
            <option value="">N’importe laquelle</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Priorité">
          <div className="grid grid-cols-3 gap-2">
            {PRIORITY_LABELS.map((label, p) => (
              <button
                key={label}
                type="button"
                aria-pressed={priority === p}
                onClick={() => setPriority(p)}
                className={`min-h-11 rounded-xl text-sm font-medium ring-1 ${priority === p ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white ring-slate-300'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </Field>
        <Field label="Note">
          <TextArea value={note} maxLength={500} placeholder="Ex. bio, marque préférée…" onChange={(e) => setNote(e.target.value)} />
        </Field>
      </div>
    </Sheet>
  );
}
