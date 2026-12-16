import { useMemo, useRef, useState, type FormEvent } from 'react';
import { useHousehold } from '@/app/session';
import { addToList } from '@/data/catalog';
import { useProductUsage, useProducts } from '@/data/queries';
import type { ListItem, Product } from '@/data/types';
import { parseQuickAdd } from '@/domain/quickAdd';
import { matchScore } from '@/domain/text';
import { formatQuantity } from '@/domain/units';
import { Icon } from '@/ui/Icon';
import { cx, useToast } from '@/ui/primitives';

/**
 * Barre d'ajout rapide, en bas de l'écran (à portée de pouce).
 *  - saisie libre : « 2 kg tomates », Entrée pour ajouter ;
 *  - autocomplétion sur le catalogue du foyer ;
 *  - produits fréquents proposés quand le champ est vide.
 */
export function QuickAdd({ listId, items }: { listId: string; items: readonly ListItem[] }) {
  const { repo } = useHousehold();
  const products = useProducts() ?? [];
  const usage = useProductUsage();
  const toast = useToast();
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const inList = useMemo(
    () => new Set(items.filter((i) => !i.checked && i.product_id).map((i) => i.product_id!)),
    [items],
  );

  const parsed = parseQuickAdd(text);
  const suggestions = useMemo(() => {
    if (!parsed.name) return [];
    return products
      .map((p) => ({ p, score: matchScore(p.name, parsed.name) + Math.min(usage.get(p.id) ?? 0, 15) }))
      .filter((x) => x.score > 15)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map((x) => x.p);
  }, [parsed.name, products, usage]);

  const frequent = useMemo(
    () =>
      products
        .filter((p) => !inList.has(p.id) && ((usage.get(p.id) ?? 0) > 0 || p.is_favorite))
        .sort((a, b) => Number(b.is_favorite) - Number(a.is_favorite) || (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0))
        .slice(0, 12),
    [products, usage, inList],
  );

  async function add(input: string | Product) {
    // Le champ est vidé AVANT l'écriture : une saisie rapide suivante n'est
    // jamais effacée par la fin d'un ajout précédent.
    const typed = text;
    setText('');
    inputRef.current?.focus();
    const result =
      typeof input === 'string'
        ? await addToList(repo, listId, input)
        : await addToList(repo, listId, { product: input, quantity: parsed.quantity, unit: parsed.unit });
    if (!result) {
      setText((current) => current || typed);
      return;
    }
    if (result.merged) toast({ message: `« ${result.item.name} » était déjà dans la liste : quantité mise à jour` });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const exact = suggestions.find((p) => matchScore(p.name, parsed.name) === 100);
    void add(exact ?? text);
  }

  const showPanel = focused && (suggestions.length > 0 || (text === '' && frequent.length > 0));

  return (
    <div className="pb-safe fixed inset-x-0 bottom-16 z-20 border-t border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto max-w-2xl px-3 py-2">
        {showPanel && (
          <div className="mb-2 max-h-56 overflow-y-auto">
            {text === '' ? (
              <>
                <div className="mb-1 px-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Fréquents</div>
                <div className="flex flex-wrap gap-2">
                  {frequent.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void add(p)}
                      className="inline-flex min-h-10 items-center gap-1 rounded-full bg-brand-50 px-3 text-sm font-medium text-brand-800 ring-1 ring-brand-200 active:bg-brand-100"
                    >
                      {p.is_favorite && <Icon name="star" size={14} />}
                      {p.name}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-xl ring-1 ring-slate-200">
                {suggestions.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void add(p)}
                      className="flex min-h-12 w-full items-center gap-2 px-3 text-left active:bg-slate-50"
                    >
                      <Icon name="plus" size={18} className="text-brand-700" />
                      <span className="flex-1 truncate">{p.name}</span>
                      {parsed.quantity != null && (
                        <span className="text-sm text-slate-500">{formatQuantity(parsed.quantity, parsed.unit ?? p.default_unit)}</span>
                      )}
                      {inList.has(p.id) && <span className="text-xs text-slate-400">déjà dans la liste</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <form onSubmit={submit} className="flex items-center gap-2">
          <label className="sr-only" htmlFor="quick-add">
            Ajouter un produit
          </label>
          <input
            id="quick-add"
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder="Ajouter… (ex. 2 kg tomates)"
            autoComplete="off"
            autoCorrect="on"
            enterKeyHint="done"
            className="min-h-12 flex-1 rounded-full border border-slate-300 bg-slate-50 px-4 focus:border-brand-600 focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            aria-label="Ajouter"
            disabled={!parsed.name}
            className={cx(
              'flex h-12 w-12 items-center justify-center rounded-full text-white',
              parsed.name ? 'bg-brand-700 active:bg-brand-800' : 'bg-slate-300',
            )}
          >
            <Icon name="plus" size={26} />
          </button>
        </form>
      </div>
    </div>
  );
}
