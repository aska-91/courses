import { useMemo } from 'react';
import { Link } from 'react-router';
import { SyncBadge } from '@/app/Layout';
import { useMembers, useTrips } from '@/data/queries';
import type { ShoppingTrip } from '@/data/types';
import { formatMoney, sumMoney } from '@/domain/money';
import { Icon } from '@/ui/Icon';
import { EmptyState, Page, PageHeader, Spinner } from '@/ui/primitives';

const monthFmt = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });
export const dateFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
export const dateTimeFmt = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'full', timeStyle: 'short' });

export function TripsPage() {
  const trips = useTrips();
  const members = useMembers();
  const months = useMemo(() => {
    const m = new Map<string, ShoppingTrip[]>();
    for (const t of trips ?? []) {
      const d = new Date(t.purchased_at);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      m.set(key, [...(m.get(key) ?? []), t]);
    }
    return [...m.entries()];
  }, [trips]);

  return (
    <>
      <PageHeader title="Historique des courses" actions={<SyncBadge />} />
      <Page>
        {!trips ? (
          <Spinner />
        ) : trips.length === 0 ? (
          <EmptyState icon="clock" title="Aucune course enregistrée">
            Après vos courses, utilisez « Valider les courses » dans une liste pour enregistrer les achats et les prix.
          </EmptyState>
        ) : (
          months.map(([key, list]) => {
            const total = sumMoney(list.map((t) => t.total_amount));
            return (
              <section key={key} className="mb-6">
                <div className="mb-2 flex items-baseline justify-between px-1">
                  <h2 className="font-semibold capitalize">{monthFmt.format(new Date(list[0]!.purchased_at))}</h2>
                  <span className="text-sm text-slate-500">
                    {list.length} course{list.length > 1 ? 's' : ''} · {formatMoney(total)}
                  </span>
                </div>
                <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
                  {list.map((t) => (
                    <li key={t.id}>
                      <Link to={`/historique/${t.id}`} className="flex min-h-16 items-center gap-3 px-4 py-2 active:bg-slate-50">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
                          <Icon name="store" size={20} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">{t.store_name ?? 'Enseigne non précisée'}</div>
                          <div className="text-sm capitalize text-slate-500">
                            {dateFmt.format(new Date(t.purchased_at))}
                            {t.shopper_id && ` · ${members.find((m) => m.user_id === t.shopper_id)?.display_name ?? ''}`}
                          </div>
                        </div>
                        <span className="font-semibold">{formatMoney(t.total_amount)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })
        )}
      </Page>
    </>
  );
}
