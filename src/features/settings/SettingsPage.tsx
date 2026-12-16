import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { signOut, useHousehold } from '@/app/session';
import { downloadText, exportHouseholdJson, exportPurchasesCsv } from '@/data/export';
import { useConflicts, useHouseholdRow, useMembers } from '@/data/queries';
import { Icon, type IconName } from '@/ui/Icon';
import { Button, Card, Page, PageHeader, SectionTitle, useToast } from '@/ui/primitives';

function Row({ to, icon, label, detail }: { to: string; icon: IconName; label: string; detail?: ReactNode }) {
  return (
    <li>
      <Link to={to} className="flex min-h-14 items-center gap-3 px-4 active:bg-slate-50">
        <Icon name={icon} className="text-brand-700" />
        <span className="flex-1">
          <span className="block font-medium">{label}</span>
          {detail && <span className="block text-sm text-slate-500">{detail}</span>}
        </span>
        <Icon name="chevronRight" size={18} className="text-slate-400" />
      </Link>
    </li>
  );
}

export function SettingsPage() {
  const { user, userId, db, householdId, sync } = useHousehold();
  const household = useHouseholdRow();
  const members = useMembers();
  const toast = useToast();
  const conflictCount = useConflicts().length;
  const [busy, setBusy] = useState(false);
  const me = members.find((m) => m.user_id === userId);
  const stamp = new Date().toISOString().slice(0, 10);

  async function logout() {
    if (sync.pending > 0 && !window.confirm(
      `${sync.pending} modification(s) n’ont pas encore été envoyées. Elles resteront sur cet appareil et seront envoyées à votre prochaine connexion. Se déconnecter quand même ?`,
    )) return;
    setBusy(true);
    await signOut();
  }

  return (
    <>
      <PageHeader title="Réglages" />
      <Page>
        <Card className="p-0">
          <ul className="divide-y divide-slate-100">
            <Row to="/reglages/compte" icon="users" label="Mon compte" detail={`${me?.display_name ?? ''} · ${user.email ?? ''}`} />
            <Row to="/reglages/foyer" icon="home" label="Foyer et membres" detail={`${household?.name ?? ''} · ${members.length} membre${members.length > 1 ? 's' : ''}`} />
          </ul>
        </Card>

        <SectionTitle>Organisation</SectionTitle>
        <Card className="p-0">
          <ul className="divide-y divide-slate-100">
            <Row to="/reglages/categories" icon="tag" label="Catégories (rayons)" detail="Ordre, noms, icônes" />
            <Row to="/reglages/enseignes" icon="store" label="Enseignes" detail="Magasins fréquentés" />
          </ul>
        </Card>

        <SectionTitle>Application</SectionTitle>
        <Card className="p-0">
          <ul className="divide-y divide-slate-100">
            <Row
              to="/reglages/synchronisation"
              icon={sync.state === 'offline' ? 'cloudOff' : 'cloud'}
              label="Synchronisation"
              detail={
                conflictCount > 0
                  ? `${conflictCount} conflit(s) à consulter`
                  : sync.pending > 0
                    ? `${sync.pending} modification(s) en attente`
                    : 'À jour'
              }
            />
            <Row to="/reglages/installation" icon="download" label="Installer sur le téléphone" />
          </ul>
        </Card>

        <SectionTitle>Mes données</SectionTitle>
        <Card className="space-y-2">
          <p className="text-sm text-slate-600">
            Vos données vous appartiennent : exportez-les à tout moment (sauvegarde, tableur, autre outil).
          </p>
          <Button
            variant="secondary"
            block
            icon="download"
            onClick={async () => {
              downloadText(`courses-${stamp}.json`, await exportHouseholdJson(db, householdId), 'application/json');
              toast({ message: 'Export JSON téléchargé' });
            }}
          >
            Tout exporter (JSON)
          </Button>
          <Button
            variant="secondary"
            block
            icon="download"
            onClick={async () => downloadText(`courses-achats-${stamp}.csv`, await exportPurchasesCsv(db, householdId), 'text/csv;charset=utf-8')}
          >
            Historique des achats (CSV)
          </Button>
        </Card>

        <Button variant="ghost" block icon="logout" className="mt-6 text-red-600" disabled={busy} onClick={() => void logout()}>
          Se déconnecter
        </Button>
        <p className="mt-4 text-center text-xs text-slate-400">Courses · version {__APP_VERSION__}</p>
      </Page>
    </>
  );
}
