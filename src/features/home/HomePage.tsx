import { useMemo } from 'react';
import { Link } from 'react-router';
import { useHousehold } from '@/app/session';
import { SyncBadge } from '@/app/Layout';
import { useConflicts, useHouseholdRow, useListCounts, useLists, useMembers, useTrips } from '@/data/queries';
import { formatMoney, sumMoney } from '@/domain/money';
import { ListCard } from '@/features/lists/ListsPage';
import { dateFmt } from '@/features/trips/TripsPage';
import { isStandalone } from '@/features/settings/InstallPage';
import { Icon } from '@/ui/Icon';
import { Card, Page, PageHeader, SectionTitle } from '@/ui/primitives';

function monthKey(d: Date): string {
  return `${d.getFullYear()}-${d.getMonth()}`;
}

export function HomePage() {
  const { userId } = useHousehold();
  const conflictCount = useConflicts().length;
  const household = useHouseholdRow();
  const members = useMembers();
  const lists = useLists();
  const counts = useListCounts();
  const trips = useTrips();
  const me = members.find((m) => m.user_id === userId);

  const active = (lists ?? []).filter((l) => l.kind === 'standard' && !l.archived_at);
  const next = [...active].sort((a, b) => (counts.get(b.id)?.remaining ?? 0) - (counts.get(a.id)?.remaining ?? 0)).slice(0, 2);

  const spending = useMemo(() => {
    const now = new Date();
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const cur = (trips ?? []).filter((t) => monthKey(new Date(t.purchased_at)) === monthKey(now));
    const last = (trips ?? []).filter((t) => monthKey(new Date(t.purchased_at)) === monthKey(prev));
    return {
      current: sumMoney(cur.map((t) => t.total_amount)),
      count: cur.length,
      previous: sumMoney(last.map((t) => t.total_amount)),
      unknown: cur.filter((t) => t.total_amount == null).length,
    };
  }, [trips]);

  return (
    <>
      <PageHeader title={household?.name ?? 'Accueil'} subtitle={me ? `Bonjour ${me.display_name}` : undefined} actions={<SyncBadge />} />
      <Page>
        {conflictCount > 0 && (
          <Link to="/reglages/synchronisation" className="mb-3 flex items-center gap-3 rounded-2xl bg-red-50 p-4 text-red-800 ring-1 ring-red-200">
            <Icon name="alert" />
            <span className="flex-1 text-sm font-medium">
              {conflictCount} modification{conflictCount > 1 ? 's' : ''} n’a pas pu être appliquée{conflictCount > 1 ? 's' : ''} telle quelle. Voir le détail.
            </span>
            <Icon name="chevronRight" />
          </Link>
        )}
        {members.length === 1 && (
          <Link to="/reglages/foyer" className="mb-3 flex items-center gap-3 rounded-2xl bg-brand-50 p-4 text-brand-800 ring-1 ring-brand-200">
            <Icon name="users" />
            <span className="flex-1 text-sm font-medium">Invitez un membre du foyer pour partager les listes.</span>
            <Icon name="chevronRight" />
          </Link>
        )}
        {!isStandalone() && (
          <Link to="/reglages/installation" className="mb-3 flex items-center gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200">
            <Icon name="download" className="text-brand-700" />
            <span className="flex-1 text-sm font-medium">Installez Courses sur l’écran d’accueil de votre téléphone.</span>
            <Icon name="chevronRight" className="text-slate-400" />
          </Link>
        )}

        <SectionTitle action={<Link to="/listes" className="text-sm font-semibold text-brand-700">Toutes</Link>}>
          Prochaines courses
        </SectionTitle>
        {next.length === 0 ? (
          <Link to="/listes" className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-brand-700 font-semibold text-white">
            <Icon name="plus" /> Créer une liste
          </Link>
        ) : (
          <div className="space-y-3">
            {next.map((l) => (
              <ListCard key={l.id} list={l} counts={counts.get(l.id)} />
            ))}
          </div>
        )}

        <SectionTitle>Dépenses du mois</SectionTitle>
        <Card>
          <div className="flex items-baseline justify-between">
            <span className="text-3xl font-bold">{formatMoney(spending.current)}</span>
            <span className="text-sm text-slate-500">
              {spending.count} course{spending.count > 1 ? 's' : ''}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Mois dernier : {formatMoney(spending.previous)}
            {spending.unknown > 0 && ` · ${spending.unknown} course${spending.unknown > 1 ? 's' : ''} sans montant`}
          </p>
          <p className="mt-2 text-xs text-slate-400">Montants réellement saisis lors de la validation des courses.</p>
        </Card>

        <SectionTitle action={<Link to="/historique" className="text-sm font-semibold text-brand-700">Historique</Link>}>
          Dernières courses
        </SectionTitle>
        {(trips ?? []).length === 0 ? (
          <p className="px-1 text-sm text-slate-500">Aucune course enregistrée pour l’instant.</p>
        ) : (
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/70">
            {(trips ?? []).slice(0, 3).map((t) => (
              <li key={t.id}>
                <Link to={`/historique/${t.id}`} className="flex min-h-14 items-center gap-3 px-4 active:bg-slate-50">
                  <span className="flex-1">
                    <span className="block font-medium">{t.store_name ?? 'Course'}</span>
                    <span className="block text-sm capitalize text-slate-500">{dateFmt.format(new Date(t.purchased_at))}</span>
                  </span>
                  <span className="font-semibold">{formatMoney(t.total_amount)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}

        <SectionTitle>Suggestions</SectionTitle>
        <Card>
          <p className="text-sm text-slate-600">
            Les suggestions de renouvellement (« il est sans doute temps de racheter du lait ») arriveront avec la
            phase 2, une fois quelques semaines d’historique accumulées.
          </p>
        </Card>
      </Page>
    </>
  );
}
