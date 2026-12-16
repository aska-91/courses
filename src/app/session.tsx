import type { User } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { closeDb, openDb, type CoursesDB } from '@/data/db';
import { LocalRepo } from '@/data/repo';
import { requireSupabase, supabase } from '@/lib/supabase';
import { SyncEngine, type SyncStatus } from '@/sync/engine';
import { subscribeHousehold } from '@/sync/realtime';
import { SupabaseRemote } from '@/sync/supabaseRemote';

// -----------------------------------------------------------------------------
// Authentification et choix du foyer
// -----------------------------------------------------------------------------
export type SessionState =
  | { status: 'loading' }
  | { status: 'signedOut' }
  | { status: 'noHousehold'; user: User; db: CoursesDB }
  | { status: 'ready'; user: User; db: CoursesDB; householdId: string };

interface SessionApi {
  state: SessionState;
  /** À appeler après création / adhésion à un foyer. */
  selectHousehold: (householdId: string) => void;
  /** Revient à l'écran d'accueil sans foyer (après avoir quitté un foyer). */
  clearHousehold: () => void;
}

const SessionContext = createContext<SessionApi | null>(null);

const householdKey = (userId: string) => `courses.household.${userId}`;

async function resolveHousehold(user: User, db: CoursesDB): Promise<string | null> {
  const saved = localStorage.getItem(householdKey(user.id));
  try {
    const { data, error } = await requireSupabase()
      .from('household_members')
      .select('household_id, joined_at')
      .eq('user_id', user.id)
      .order('joined_at');
    if (error) throw error;
    const ids = (data ?? []).map((r) => r.household_id as string);
    if (saved && ids.includes(saved)) return saved;
    return ids[0] ?? null;
  } catch {
    // Hors ligne : on se fie au dernier foyer connu localement.
    if (saved) return saved;
    const m = await db.members.where('household_id').notEqual('').filter((x) => x.user_id === user.id).first();
    return m?.household_id ?? null;
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: 'loading' });
  const currentUser = useRef<string | null>(null);

  const applyUser = useCallback(async (user: User | null) => {
    if (!user) {
      currentUser.current = null;
      closeDb();
      setState({ status: 'signedOut' });
      return;
    }
    if (currentUser.current === user.id) return;
    currentUser.current = user.id;
    const db = openDb(user.id);
    const householdId = await resolveHousehold(user, db);
    if (currentUser.current !== user.id) return;
    if (householdId) {
      localStorage.setItem(householdKey(user.id), householdId);
      setState({ status: 'ready', user, db, householdId });
    } else {
      setState({ status: 'noHousehold', user, db });
    }
  }, []);

  useEffect(() => {
    const client = requireSupabase();
    void client.auth.getSession().then(({ data }) => applyUser(data.session?.user ?? null));
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      // Rappel synchrone recommandé par Supabase : le travail asynchrone est différé.
      setTimeout(() => void applyUser(session?.user ?? null), 0);
    });
    return () => data.subscription.unsubscribe();
  }, [applyUser]);

  const api = useMemo<SessionApi>(
    () => ({
      state,
      selectHousehold: (householdId) => {
        setState((s) => {
          if (s.status === 'loading' || s.status === 'signedOut') return s;
          localStorage.setItem(householdKey(s.user.id), householdId);
          return { status: 'ready', user: s.user, db: s.db, householdId };
        });
      },
      clearHousehold: () => {
        setState((s) => {
          if (s.status === 'loading' || s.status === 'signedOut') return s;
          localStorage.removeItem(householdKey(s.user.id));
          return { status: 'noHousehold', user: s.user, db: s.db };
        });
      },
    }),
    [state],
  );

  return <SessionContext.Provider value={api}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionApi {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('SessionProvider manquant');
  return ctx;
}

// -----------------------------------------------------------------------------
// Foyer actif : base locale, écritures, synchronisation
// -----------------------------------------------------------------------------
export interface HouseholdContextValue {
  user: User;
  userId: string;
  householdId: string;
  db: CoursesDB;
  repo: LocalRepo;
  engine: SyncEngine;
  sync: SyncStatus;
  online: boolean;
  realtime: boolean;
}

const HouseholdContext = createContext<HouseholdContextValue | null>(null);

export function HouseholdProvider({
  user,
  db,
  householdId,
  children,
}: {
  user: User;
  db: CoursesDB;
  householdId: string;
  children: ReactNode;
}) {
  const engine = useMemo(() => new SyncEngine(db, new SupabaseRemote(requireSupabase()), householdId), [db, householdId]);
  const syncSoon = useRef<() => void>(() => {});
  const repo = useMemo(
    () => new LocalRepo(db, user.id, householdId, () => syncSoon.current()),
    [db, user.id, householdId],
  );
  const [sync, setSync] = useState<SyncStatus>(engine.getStatus());
  const [online, setOnline] = useState(navigator.onLine);
  const [realtime, setRealtime] = useState(false);

  useEffect(() => engine.subscribe(setSync), [engine]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Regroupe les écritures rapprochées (ex. plusieurs articles cochés).
    syncSoon.current = () => {
      void engine.refreshCounts();
      clearTimeout(timer);
      timer = setTimeout(() => void engine.sync(), 400);
    };
    void engine.sync();

    const onOnline = () => {
      setOnline(true);
      void engine.sync();
    };
    const onOffline = () => setOnline(false);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void engine.sync();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    document.addEventListener('visibilitychange', onVisible);
    // Filet de sécurité si un événement temps réel est perdu.
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') void engine.sync();
    }, 60_000);
    const unsubscribe = subscribeHousehold(requireSupabase(), householdId, () => syncSoon.current(), setRealtime);

    return () => {
      clearTimeout(timer);
      clearInterval(interval);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      document.removeEventListener('visibilitychange', onVisible);
      unsubscribe();
    };
  }, [engine, householdId]);

  const value = useMemo<HouseholdContextValue>(
    () => ({ user, userId: user.id, householdId, db, repo, engine, sync, online, realtime }),
    [user, householdId, db, repo, engine, sync, online, realtime],
  );
  return <HouseholdContext.Provider value={value}>{children}</HouseholdContext.Provider>;
}

export function useHousehold(): HouseholdContextValue {
  const ctx = useContext(HouseholdContext);
  if (!ctx) throw new Error('HouseholdProvider manquant');
  return ctx;
}

export async function signOut(): Promise<void> {
  // « local » : fonctionne aussi hors ligne (la session est oubliée sur cet appareil).
  await supabase?.auth.signOut({ scope: 'local' });
}
