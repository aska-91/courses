// Scénario de bout en bout du MVP dans un vrai navigateur (Chromium) :
// deux téléphones (Alice et Bob) + un foyer étranger (Mallory).
//
// Prérequis : npx supabase start ; npm run build ; npx vite preview --port 4173
// Usage     : node e2e/mvp.e2e.mjs [dossier-captures]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const BASE = process.env.E2E_URL ?? 'http://localhost:4173';
const SHOTS = process.argv[2] ?? 'e2e-screenshots';
mkdirSync(SHOTS, { recursive: true });
const stamp = Date.now();
const password = 'motdepasse-e2e-123';
let step = 0;

function log(msg) {
  console.log(`✓ ${msg}`);
}

async function shot(page, name) {
  await page.screenshot({ path: `${SHOTS}/${String(++step).padStart(2, '0')}-${name}.png` });
}

async function signUp(page, who) {
  await page.goto(BASE);
  await page.getByRole('tab', { name: 'Créer un compte' }).click();
  await page.getByLabel('Adresse e-mail').fill(`${who}-${stamp}@example.com`);
  await page.getByLabel('Mot de passe').fill(password);
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  await page.getByRole('heading', { name: 'Bienvenue !' }).waitFor();
}

const browser = await chromium.launch();
const phone = devices['iPhone 13'];
const ctxA = await browser.newContext({ ...phone, deviceScaleFactor: 1 });
const ctxB = await browser.newContext({ ...devices['Pixel 7'], deviceScaleFactor: 1 });
const ctxM = await browser.newContext({ ...phone, deviceScaleFactor: 1 });
const alice = await ctxA.newPage();
const bob = await ctxB.newPage();
const mallory = await ctxM.newPage();
for (const [n, p] of [['A', alice], ['B', bob], ['M', mallory]]) {
  p.on('pageerror', (e) => console.error(`[${n}] erreur page :`, e.name, e.message, (e.stack ?? '').split('\n').slice(0, 3).join(' | ')));
}

try {
  // 1. Alice crée son compte et son foyer
  await alice.goto(BASE);
  await shot(alice, 'connexion');
  await signUp(alice, 'alice');
  await shot(alice, 'bienvenue');
  await alice.getByLabel('Votre prénom').fill('Alice');
  await alice.getByRole('button', { name: 'Créer le foyer' }).click();
  await alice.getByText('Bonjour Alice').waitFor();
  await shot(alice, 'accueil');
  log('Alice : compte et foyer créés');

  // 2. Invitation
  await alice.goto(`${BASE}/reglages/foyer`);
  await alice.getByRole('button', { name: 'Générer un code d’invitation' }).click();
  const codeEl = alice.locator('.font-mono').first();
  await codeEl.waitFor();
  const code = (await codeEl.textContent()).trim();
  await shot(alice, 'invitation');
  log(`Alice : code d’invitation ${code}`);

  // 3. Bob rejoint le foyer
  await signUp(bob, 'bob');
  await bob.getByRole('button', { name: /Rejoindre un foyer/ }).click();
  await bob.getByLabel('Votre prénom').fill('Bob');
  await bob.getByLabel('Code d’invitation').fill(code);
  await bob.getByRole('button', { name: 'Rejoindre', exact: true }).click();
  await bob.getByText('Bonjour Bob').waitFor();
  log('Bob : a rejoint le foyer');

  // 4. Alice crée une liste et ajoute des produits rapidement
  await alice.goto(`${BASE}/listes`);
  await alice.getByRole('button', { name: 'Nouvelle liste' }).click();
  const dialog = alice.getByRole('dialog');
  await dialog.getByLabel('Nom').fill('Semaine');
  await dialog.getByRole('button', { name: 'Créer' }).click();
  const input = alice.getByLabel('Ajouter un produit');
  for (const t of ['2 kg tomates', 'lait x6', 'pain', 'papier toilette']) {
    await input.fill(t);
    await input.press('Enter');
  }
  await alice.getByRole('button', { name: /^Tomates/ }).waitFor();
  await alice.getByText('Fruits et légumes').first().waitFor();
  await input.blur();
  await shot(alice, 'liste');
  log('Alice : 4 produits ajoutés, regroupés par catégorie');

  // 5. Bob voit la liste se synchroniser
  await bob.goto(`${BASE}/listes`);
  await bob.getByText('Semaine').click();
  await bob.getByRole('button', { name: /^Papier toilette/ }).waitFor({ timeout: 10000 });
  log('Bob : voit les 4 produits');

  // 6. Bob coche en mode courses ; Alice le voit
  await bob.getByRole('link', { name: 'Mode courses' }).click();
  await bob.getByRole('checkbox', { name: /Tomates/ }).click();
  await shot(bob, 'mode-courses');
  await alice.getByText('Dans le panier (1)').waitFor({ timeout: 10000 });
  log('Alice : voit les tomates cochées par Bob (temps réel)');

  // 7. Alice hors ligne : ajout, rechargement, retour du réseau
  await alice.evaluate(() => navigator.serviceWorker?.ready);
  await ctxA.setOffline(true);
  await input.fill('beurre');
  await input.press('Enter');
  await alice.getByRole('button', { name: /^Beurre/ }).waitFor();
  await alice.getByText(/Hors ligne \(2\)/).waitFor(); // produit + article en attente d'envoi
  await alice.reload();
  await alice.getByRole('button', { name: /^Beurre/ }).waitFor();
  await shot(alice, 'hors-ligne-apres-rechargement');
  log('Alice : ajout hors ligne conservé après rechargement de l’application');
  await ctxA.setOffline(false);
  await alice.evaluate(() => window.dispatchEvent(new Event('online')));
  await bob.getByRole('checkbox', { name: /Beurre/ }).waitFor({ timeout: 15000 });
  log('Bob : reçoit le beurre ajouté hors ligne par Alice');

  // 8. Bob coche le lait puis valide les courses avec les prix
  await bob.getByRole('checkbox', { name: /Lait/ }).click();
  await bob.getByRole('link', { name: /Terminer et valider/ }).click();
  await bob.getByLabel('Enseigne').selectOption({ label: 'Lidl' });
  const cards = bob.locator('main .rounded-2xl').filter({ has: bob.getByLabel('Produit') });
  const tomates = cards.filter({ has: bob.locator('input[value="Tomates"]') });
  await tomates.getByLabel('Total ligne (€)').fill('3,98');
  const lait = cards.filter({ has: bob.locator('input[value="Lait"]') });
  await lait.getByLabel('Prix unitaire (€)').fill('0,99');
  await shot(bob, 'validation');
  await bob.getByRole('button', { name: 'Enregistrer les courses' }).click();
  await bob.getByText('9,92 €').first().waitFor();
  await shot(bob, 'course-enregistree');
  log('Bob : courses validées (3,98 € + 6 × 0,99 € = 9,92 €)');

  // 9. Alice retrouve la course dans l'historique ; articles achetés retirés
  await alice.goto(`${BASE}/historique`);
  await alice.getByText('Lidl').first().waitFor({ timeout: 15000 });
  await alice.getByText('9,92 €').first().waitFor();
  await shot(alice, 'historique');
  await alice.goto(`${BASE}/listes`);
  await alice.getByText('Semaine').click();
  await alice.getByRole('button', { name: /^Pain/ }).waitFor();
  if (await alice.getByRole('button', { name: /^Tomates/ }).count()) throw new Error('les tomates auraient dû quitter la liste');
  log('Alice : course visible dans l’historique, articles achetés retirés de la liste');

  // 10. Prix visibles sur la fiche produit
  await alice.goto(`${BASE}/produits`);
  await alice.getByRole('link', { name: /Lait/ }).click();
  await alice.getByText('Prix par enseigne').waitFor();
  await alice.getByText(/0,99\s€/).first().waitFor();
  await shot(alice, 'produit-prix');
  log('Alice : prix payé visible sur la fiche produit');

  // 11. Un autre foyer ne voit rien
  await signUp(mallory, 'mallory');
  await mallory.getByLabel('Votre prénom').fill('Mallory');
  await mallory.getByRole('button', { name: 'Créer le foyer' }).click();
  await mallory.getByText('Bonjour Mallory').waitFor();
  await mallory.goto(`${BASE}/listes`);
  await mallory.getByText('Aucune liste en cours').waitFor();
  await mallory.goto(`${BASE}/historique`);
  await mallory.getByText('Aucune course enregistrée').waitFor();
  log('Mallory (autre foyer) : aucune donnée d’Alice et Bob visible');

  // 12. Fermeture / réouverture : données conservées
  const ctxA2 = await browser.newContext({ ...phone, deviceScaleFactor: 1, storageState: await ctxA.storageState() });
  const alice2 = await ctxA2.newPage();
  await alice2.goto(`${BASE}/historique`);
  await alice2.getByText('9,92 €').first().waitFor({ timeout: 15000 });
  log('Réouverture : session et données retrouvées');

  console.log('\nScénario MVP complet : OK');
} catch (e) {
  console.error('\nÉCHEC :', e.message);
  await shot(alice, 'echec-alice').catch(() => {});
  await shot(bob, 'echec-bob').catch(() => {});
  process.exitCode = 1;
} finally {
  await browser.close();
}
