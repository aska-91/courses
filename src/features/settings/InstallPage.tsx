import { useEffect, useState } from 'react';
import { Button, Card, Page, PageHeader, SectionTitle } from '@/ui/primitives';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
  });
}

export function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIos(): boolean {
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function InstallPage() {
  const [canPrompt, setCanPrompt] = useState(deferredPrompt != null);
  useEffect(() => {
    const on = () => setTimeout(() => setCanPrompt(deferredPrompt != null), 0);
    window.addEventListener('beforeinstallprompt', on);
    return () => window.removeEventListener('beforeinstallprompt', on);
  }, []);

  return (
    <>
      <PageHeader title="Installer l’application" back="/reglages" />
      <Page>
        {isStandalone() ? (
          <Card>
            <p className="font-medium text-brand-800">Courses est déjà installée sur cet appareil. 🎉</p>
          </Card>
        ) : (
          canPrompt && (
            <Button
              block
              icon="download"
              onClick={async () => {
                await deferredPrompt?.prompt();
                deferredPrompt = null;
                setCanPrompt(false);
              }}
            >
              Installer maintenant
            </Button>
          )
        )}

        <SectionTitle>iPhone / iPad {isIos() ? '(votre appareil)' : ''}</SectionTitle>
        <Card>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700">
            <li>Ouvrez cette page dans <strong>Safari</strong> (iOS 16.4 et plus : Chrome ou Edge conviennent aussi).</li>
            <li>Touchez le bouton <strong>Partager</strong> (carré avec une flèche vers le haut).</li>
            <li>Choisissez <strong>« Sur l’écran d’accueil »</strong>, puis <strong>Ajouter</strong>.</li>
            <li>Ouvrez Courses depuis l’icône : reconnectez-vous une fois (l’application installée a son propre espace de stockage).</li>
          </ol>
        </Card>

        <SectionTitle>Android</SectionTitle>
        <Card>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-slate-700">
            <li>Ouvrez cette page dans <strong>Chrome</strong>.</li>
            <li>Touchez <strong>Installer</strong> dans la bannière, ou le menu <strong>⋮</strong> puis <strong>« Installer l’application »</strong>.</li>
          </ol>
        </Card>

        <SectionTitle>Ordinateur</SectionTitle>
        <Card>
          <p className="text-sm text-slate-700">
            Dans Chrome ou Edge, cliquez sur l’icône d’installation à droite de la barre d’adresse. L’application fonctionne
            aussi simplement dans un onglet.
          </p>
        </Card>
      </Page>
    </>
  );
}
