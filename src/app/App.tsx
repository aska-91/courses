import { Navigate, Route, Routes } from 'react-router';
import { isSupabaseConfigured } from '@/lib/supabase';
import { AuthScreen } from '@/features/auth/AuthScreen';
import { Onboarding } from '@/features/household/Onboarding';
import { HomePage } from '@/features/home/HomePage';
import { ListsPage } from '@/features/lists/ListsPage';
import { ListPage } from '@/features/lists/ListPage';
import { ShoppingMode } from '@/features/shopping/ShoppingMode';
import { FinalizePage } from '@/features/trips/FinalizePage';
import { TripsPage } from '@/features/trips/TripsPage';
import { TripPage } from '@/features/trips/TripPage';
import { ProductsPage } from '@/features/products/ProductsPage';
import { ProductPage } from '@/features/products/ProductPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { AccountPage } from '@/features/settings/AccountPage';
import { HouseholdPage } from '@/features/settings/HouseholdPage';
import { CategoriesPage, StoresPage } from '@/features/settings/CatalogSettings';
import { SyncPage } from '@/features/settings/SyncPage';
import { InstallPage } from '@/features/settings/InstallPage';
import { Spinner } from '@/ui/primitives';
import { Layout } from './Layout';
import { HouseholdProvider, SessionProvider, useSession } from './session';
import { UpdatePrompt } from './UpdatePrompt';

function ConfigMissing() {
  return (
    <div className="mx-auto max-w-md p-8">
      <h1 className="text-xl font-bold">Configuration manquante</h1>
      <p className="mt-2 text-slate-600">
        Les variables <code>VITE_SUPABASE_URL</code> et <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> ne sont pas définies.
        Copiez <code>.env.example</code> en <code>.env.local</code> et renseignez-les (voir README).
      </p>
    </div>
  );
}

function Gate() {
  const { state } = useSession();
  if (state.status === 'loading') {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner label="Ouverture…" />
      </div>
    );
  }
  if (state.status === 'signedOut') return <AuthScreen />;
  if (state.status === 'noHousehold') return <Onboarding />;
  return (
    <HouseholdProvider key={state.householdId} user={state.user} db={state.db} householdId={state.householdId}>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<HomePage />} />
          <Route path="listes" element={<ListsPage />} />
          <Route path="listes/:listId" element={<ListPage />} />
          <Route path="listes/:listId/magasin" element={<ShoppingMode />} />
          <Route path="listes/:listId/valider" element={<FinalizePage />} />
          <Route path="historique" element={<TripsPage />} />
          <Route path="historique/:tripId" element={<TripPage />} />
          <Route path="produits" element={<ProductsPage />} />
          <Route path="produits/:productId" element={<ProductPage />} />
          <Route path="reglages" element={<SettingsPage />} />
          <Route path="reglages/compte" element={<AccountPage />} />
          <Route path="reglages/mot-de-passe" element={<AccountPage />} />
          <Route path="reglages/foyer" element={<HouseholdPage />} />
          <Route path="reglages/categories" element={<CategoriesPage />} />
          <Route path="reglages/enseignes" element={<StoresPage />} />
          <Route path="reglages/synchronisation" element={<SyncPage />} />
          <Route path="reglages/installation" element={<InstallPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HouseholdProvider>
  );
}

export function App() {
  if (!isSupabaseConfigured) return <ConfigMissing />;
  return (
    <SessionProvider>
      <Gate />
      <UpdatePrompt />
    </SessionProvider>
  );
}
