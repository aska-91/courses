import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { SYNCED_TABLES } from '@/data/types';

/**
 * Écoute les modifications du foyer en temps réel. Chaque événement déclenche
 * simplement une synchronisation (pull) : le contenu de l'événement n'est pas
 * utilisé directement, ce qui garde une seule voie d'écriture locale, robuste
 * même si des événements sont perdus (mise en veille, réseau instable).
 */
export function subscribeHousehold(
  client: SupabaseClient,
  householdId: string,
  onChange: () => void,
  onStatus?: (connected: boolean) => void,
): () => void {
  let channel: RealtimeChannel = client.channel(`household:${householdId}`);
  for (const table of SYNCED_TABLES) {
    channel = channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table, filter: `household_id=eq.${householdId}` },
      onChange,
    );
  }
  channel = channel
    .on('postgres_changes', { event: '*', schema: 'public', table: 'household_members', filter: `household_id=eq.${householdId}` }, onChange)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'households', filter: `id=eq.${householdId}` }, onChange)
    // « SUBSCRIBED » arrive avant que l'écoute PostgreSQL soit réellement
    // active (quelques secondes plus tard sur un serveur qui démarre) : une
    // modification faite entre les deux ne produit aucun événement. On
    // rattrape donc aussi quand le serveur confirme l'écoute.
    .on('system', {}, (payload: { extension?: string; status?: string }) => {
      if (payload.extension === 'postgres_changes' && payload.status === 'ok') onChange();
    });
  channel.subscribe((status) => {
    onStatus?.(status === 'SUBSCRIBED');
    // À la (re)connexion, rattraper ce qui a pu être manqué.
    if (status === 'SUBSCRIBED') onChange();
  });
  return () => {
    void client.removeChannel(channel);
  };
}
