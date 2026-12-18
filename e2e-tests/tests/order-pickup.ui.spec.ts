import { test, expect, Page } from '@playwright/test';
import {
  MANAGER, PASSWORD, availableDishes, findRestaurant, getOrder, login, openAllDay, setStatus, uniqueEmail, Order,
} from './helpers';

/**
 * Navigation interne de l'application (sans rechargement). Le front garde le jeton
 * d'accès en mémoire seulement: un `page.goto` après connexion le perdrait tant
 * qu'auth-service ne pose pas le cookie HttpOnly de renouvellement.
 */
async function goClient(page: Page, path: string) {
  await page.evaluate((p) => {
    window.history.pushState({}, '', p);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);
}

// Les tests API ont presque épuisé la limite de connexions d'auth-service (60 par minute et par IP):
// en CI on laisse la fenêtre se vider avant que le navigateur s'inscrive.
test.beforeAll(async () => {
  test.setTimeout(90_000);
  if (process.env.CI) await new Promise((r) => setTimeout(r, 61_000));
});

// Parcours "commande en retrait" dans le navigateur: inscription, choix d'un plat,
// panier, paiement (passerelle fake, sans carte), puis suivi après préparation.
test('un nouveau client s\'inscrit, commande en retrait et suit sa commande', async ({ page, request }) => {
  const restaurant = await findRestaurant(request);
  await openAllDay(request, await login(request, MANAGER.email, MANAGER.password), restaurant.id);
  const dish = (await availableDishes(request, restaurant.id))[0];
  const email = uniqueEmail('ui');

  // Inscription
  await page.goto('/register');
  await page.getByLabel('Adresse e-mail').or(page.locator('#register-email')).fill(email);
  await page.locator('#register-password').fill(PASSWORD);
  await page.locator('#register-confirm').fill(PASSWORD);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Créer mon compte' }).click();
  // L'animation de bienvenue ramène à l'accueil: on attend la fin avant de naviguer.
  await expect(page).toHaveURL(/\/$/, { timeout: 20_000 });

  // Choix du plat dans le restaurant
  await goClient(page, `/restaurants/${restaurant.id}`);
  await page.getByRole('button', { name: `Ajouter ${dish.name} au panier` }).click();

  // Panier en retrait
  await goClient(page, '/cart');
  await page.getByRole('button', { name: 'À emporter' }).click();
  await expect(page.getByText(/Retrait au restaurant/)).toBeVisible();
  await expect(page.getByText(dish.name).first()).toBeVisible();

  // Paiement: la passerelle fake accepte sans saisie de carte.
  await page.getByRole('button', { name: 'Passer la commande' }).click();
  await expect(page).toHaveURL(/\/orders\/[0-9a-f-]{36}/, { timeout: 30_000 });
  const orderId = page.url().match(/orders\/([0-9a-f-]{36})/)![1];

  // La commande existe côté API, confirmée, au bon prix et en retrait.
  const customerToken = await login(request, email);
  const order: Order = await getOrder(request, customerToken, orderId);
  expect(order.fulfillment).toBe('PICKUP');
  expect(order.status).toBe('CONFIRMED');
  expect(order.total_amount_cents).toBe(dish.price_cents);

  // Le restaurant la prépare; le client la voit avancer après rechargement.
  const managerToken = await login(request, MANAGER.email, MANAGER.password);
  expect((await setStatus(request, managerToken, orderId, 'IN_PREPARATION')).status()).toBe(200);
  expect((await setStatus(request, managerToken, orderId, 'READY_FOR_PICKUP')).status()).toBe(200);

  expect((await getOrder(request, customerToken, orderId)).status).toBe('READY_FOR_PICKUP');
  await goClient(page, '/'); // quitte puis rouvre la page de suivi: les données sont relues
  await goClient(page, `/orders/${orderId}`);
  await expect(page.getByText(/prête|prêt à|à retirer|retrait/i).first()).toBeVisible();
});

test('un visiteur non connecté doit se connecter pour commander', async ({ page, request }) => {
  const restaurant = await findRestaurant(request);
  const dish = (await availableDishes(request, restaurant.id))[0];

  await page.goto(`/restaurants/${restaurant.id}`);
  await page.getByRole('button', { name: `Ajouter ${dish.name} au panier` }).click();
  await page.goto('/cart');

  await expect(page.getByText('Connectez-vous pour commander')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Passer la commande' })).toHaveCount(0);
});
