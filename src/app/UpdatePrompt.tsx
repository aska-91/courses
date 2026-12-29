import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

/**
 * Mise à jour de l'application : le nouveau code est téléchargé en arrière-plan
 * et l'utilisateur choisit le moment du rechargement (jamais en pleine saisie).
 */
export function UpdatePrompt() {
  const [update, setUpdate] = useState<null | (() => Promise<void>)>(null);
  const [offlineReady, setOfflineReady] = useState(false);

  useEffect(() => {
    if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
    const updateSW = registerSW({
      onNeedRefresh: () => setUpdate(() => () => updateSW(true)),
      onOfflineReady: () => {
        setOfflineReady(true);
        setTimeout(() => setOfflineReady(false), 4000);
      },
      onRegisteredSW: (_url, registration) => {
        // Vérifie les mises à jour toutes les heures quand l'application reste ouverte.
        if (registration) setInterval(() => void registration.update(), 60 * 60 * 1000);
      },
    });
  }, []);

  if (!update && !offlineReady) return null;
  return (
    <div className="pb-safe fixed inset-x-0 top-0 z-50 flex justify-center p-3">
      <div className="flex w-full max-w-md items-center gap-3 rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg">
        <span className="flex-1">
          {update ? 'Une nouvelle version de Courses est disponible.' : 'Courses fonctionne maintenant hors ligne.'}
        </span>
        {update && (
          <button type="button" className="font-semibold text-brand-200" onClick={() => void update()}>
            Mettre à jour
          </button>
        )}
      </div>
    </div>
  );
}
