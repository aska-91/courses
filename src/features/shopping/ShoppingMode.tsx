import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { SyncBadge } from '@/app/Layout';
import { useCategories, useList, useListItems, useMembers, useStores } from '@/data/queries';
import { groupItems } from '@/features/lists/grouping';
import { ItemRow } from '@/features/lists/ItemRow';
import { useGroupMode, useToggleItem } from '@/features/lists/ListPage';
import { Icon } from '@/ui/Icon';
import { EmptyState, Spinner } from '@/ui/primitives';

/** Garde l'écran allumé pendant les courses (si le navigateur le permet). */
function useWakeLock() {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const request = async () => {
      try {
        if ('wakeLock' in navigator && document.visibilityState === 'visible') {
          lock = await navigator.wakeLock.request('screen');
          if (cancelled) void lock.release();
        }
      } catch {
        /* non pris en charge ou refusé : sans conséquence */
      }
    };
    void request();
    const onVisible = () => void request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release();
    };
  }, []);
}

/**
 * Mode courses : uniquement ce qu'il reste à acheter, en grand, regroupé par
 * rayon. Toute la ligne est une cible tactile ; le panier se replie en bas.
 */
export function ShoppingMode() {
  const { listId } = useParams();
  const list = useList(listId);
  const items = useListItems(listId);
  const categories = useCategories() ?? [];
  const stores = useStores() ?? [];
  const members = useMembers();
  const toggle = useToggleItem();
  const [groupMode] = useGroupMode();
  const [showCart, setShowCart] = useState(false);
  useWakeLock();

  const remaining = useMemo(() => items?.filter((i) => !i.checked) ?? [], [items]);
  const checked = useMemo(
    () => (items?.filter((i) => i.checked) ?? []).sort((a, b) => (b.checked_at ?? '').localeCompare(a.checked_at ?? '')),
    [items],
  );
  const groups = useMemo(() => groupItems(remaining, categories, stores, groupMode), [remaining, categories, stores, groupMode]);

  if (!list || !items) return <Spinner />;
  const total = items.length;
  const progress = total ? Math.round((checked.length / total) * 100) : 0;

  return (
    <div className="min-h-dvh bg-white">
      <header className="pt-safe sticky top-0 z-20 bg-brand-700 text-white shadow">
        <div className="mx-auto flex max-w-2xl items-center gap-2 px-2 py-2">
          <Link to={`/listes/${list.id}`} aria-label="Quitter le mode courses" className="flex h-11 w-11 items-center justify-center rounded-full active:bg-brand-800">
            <Icon name="x" />
          </Link>
          <div className="min-w-0 flex-1">
            <div className="truncate font-bold">{list.name}</div>
            <div className="text-sm text-brand-100">
              {remaining.length === 0 ? 'Tout est dans le panier !' : `Encore ${remaining.length} article${remaining.length > 1 ? 's' : ''}`}
            </div>
          </div>
          <div className="rounded-full bg-white px-1">
            <SyncBadge />
          </div>
        </div>
        <div className="h-1.5 bg-brand-800" aria-hidden="true">
          <div className="h-full bg-brand-200 transition-all" style={{ width: `${progress}%` }} />
        </div>
      </header>

      <main className="mx-auto max-w-2xl pb-40">
        {remaining.length === 0 && total > 0 && <EmptyState icon="check" title="Liste terminée">Validez les courses pour enregistrer les prix.</EmptyState>}
        {total === 0 && <EmptyState icon="list" title="Liste vide" />}
        {groups.map((g) => (
          <section key={g.key}>
            <h2 className="sticky top-[calc(env(safe-area-inset-top)+4rem)] z-10 border-b border-slate-100 bg-slate-50 px-4 py-2 text-sm font-bold uppercase tracking-wide text-slate-600">
              {g.icon ? `${g.icon} ` : ''}
              {g.title}
            </h2>
            <ul className="divide-y divide-slate-100">
              {g.items.map((item) => (
                <li key={item.id}>
                  <ItemRow large item={item} onToggle={() => void toggle(item)} />
                </li>
              ))}
            </ul>
          </section>
        ))}

        {checked.length > 0 && (
          <section className="mt-4 border-t-8 border-slate-100">
            <button
              type="button"
              aria-expanded={showCart}
              onClick={() => setShowCart((v) => !v)}
              className="flex min-h-14 w-full items-center gap-2 px-4 text-left font-semibold text-slate-600"
            >
              <Icon name={showCart ? 'chevronDown' : 'chevronRight'} />
              Dans le panier ({checked.length})
            </button>
            {showCart && (
              <ul className="divide-y divide-slate-100 bg-slate-50/60">
                {checked.map((item) => (
                  <li key={item.id}>
                    <ItemRow
                      large
                      item={item}
                      memberName={members.find((m) => m.user_id === item.checked_by)?.display_name}
                      onToggle={() => void toggle(item)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
      </main>

      {checked.length > 0 && (
        <div className="pb-safe fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white px-4 py-3">
          <Link
            to={`/listes/${list.id}/valider`}
            className="mx-auto flex min-h-14 max-w-2xl items-center justify-center gap-2 rounded-2xl bg-brand-700 text-lg font-semibold text-white active:bg-brand-800"
          >
            <Icon name="check" /> Terminer et valider
          </Link>
        </div>
      )}
    </div>
  );
}
