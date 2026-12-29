import { NavLink, Outlet, useLocation } from 'react-router';
import { Icon, type IconName } from '@/ui/Icon';
import { cx } from '@/ui/primitives';
import { useConflicts } from '@/data/queries';
import { useHousehold } from './session';

const TABS: Array<{ to: string; label: string; icon: IconName; end?: boolean }> = [
  { to: '/', label: 'Accueil', icon: 'home', end: true },
  { to: '/listes', label: 'Listes', icon: 'list' },
  { to: '/produits', label: 'Produits', icon: 'box' },
  { to: '/historique', label: 'Historique', icon: 'clock' },
  { to: '/reglages', label: 'Réglages', icon: 'settings' },
];

/** Indicateur discret de l'état de synchronisation. */
export function SyncBadge() {
  const { sync, online } = useHousehold();
  let label: string;
  let tone: string;
  let icon: IconName = 'cloud';
  if (!online || sync.state === 'offline') {
    label = sync.pending ? `Hors ligne (${sync.pending})` : 'Hors ligne';
    tone = 'bg-amber-100 text-amber-800';
    icon = 'cloudOff';
  } else if (sync.state === 'error') {
    label = 'Erreur de synchronisation';
    tone = 'bg-red-100 text-red-700';
    icon = 'alert';
  } else if (sync.pending > 0) {
    // Envoi en cours : discret (icône + compteur) pour ne pas masquer le titre.
    label = String(sync.pending);
    tone = 'bg-slate-100 text-slate-600';
    icon = 'refresh';
  } else {
    return null;
  }
  return (
    <NavLink
      to="/reglages/synchronisation"
      aria-label={`Synchronisation : ${label}`}
      className={cx('inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium', tone)}
    >
      <Icon name={icon} size={14} />
      {label}
    </NavLink>
  );
}

export function Layout() {
  const conflictCount = useConflicts().length;
  const location = useLocation();
  // Le mode courses et la validation occupent tout l'écran.
  const immersive = /\/listes\/[^/]+\/(magasin|valider)/.test(location.pathname);
  return (
    <div className="min-h-dvh">
      <Outlet />
      {!immersive && (
        <nav
          aria-label="Navigation principale"
          className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur"
        >
          <ul className="mx-auto grid max-w-2xl grid-cols-5">
            {TABS.map((t) => (
              <li key={t.to}>
                <NavLink
                  to={t.to}
                  end={t.end}
                  className={({ isActive }) =>
                    cx(
                      'relative flex min-h-16 flex-col items-center justify-center gap-0.5 text-[11px] font-medium',
                      isActive ? 'text-brand-700' : 'text-slate-500',
                    )
                  }
                >
                  <Icon name={t.icon} size={24} />
                  {t.label}
                  {t.to === '/reglages' && conflictCount > 0 && (
                    <span className="absolute right-[calc(50%-18px)] top-2 h-2.5 w-2.5 rounded-full bg-red-500" />
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </div>
  );
}
