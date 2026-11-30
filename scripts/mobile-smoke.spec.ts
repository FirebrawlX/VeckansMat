import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const root = resolve('dist/veckans-mat/browser');
const contentTypes: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.ico': 'image/x-icon',
};
const server = createServer(async (request, response) => {
  const pathname = new URL(request.url ?? '/', 'http://localhost').pathname;
  const path = resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
  if (!path.startsWith(`${root}${sep}`)) {
    response.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(path);
    response.writeHead(200, { 'Content-Type': contentTypes[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch {
    response.writeHead(404).end();
  }
});

const recipe = (id: string, title: string) => ({
  id, title, description: '', prepMinutes: null, cookMinutes: null, servings: null,
  foodType: 'vegetarian', mealKind: 'dinner', difficulty: 'easy', favorite: false,
  kidFriendly: false, confirmed: false, ingredients: [], steps: [], createdAt: 1, updatedAt: 1,
});
const recipes = [recipe('r1', 'Soppa'), recipe('r2', 'Pasta')];
let browser: Browser | undefined;
let origin: string;

describe('mobile planning layout', () => {
  beforeAll(async () => {
    await new Promise<void>((resolveListen, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolveListen);
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Local test server did not start');
    origin = `http://127.0.0.1:${address.port}`;
    browser = await chromium.launch({ headless: true });
  });

  afterAll(async () => {
    await browser?.close();
    if (server.listening) {
      await new Promise<void>((resolveClose, reject) =>
        server.close((error) => error ? reject(error) : resolveClose()));
    }
  });

  it.each([360, 393])('keeps weekly cards compact and controls accessible at %ipx', async (width) => {
    if (!browser) throw new Error('Browser did not start');
    const context = await browser.newContext({
      viewport: { width, height: 800 }, isMobile: true, hasTouch: true,
    });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(5_000);
      const unexpected: string[] = [];
      await page.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin) {
          unexpected.push(request.url());
          return route.abort();
        }
        if (!url.pathname.startsWith('/api/')) return route.continue();
        if (request.method() !== 'GET') {
          unexpected.push(`${request.method()} ${url.pathname}`);
          return route.abort();
        }
        let body: unknown;
        switch (url.pathname) {
          case '/api/auth/session': body = { authenticated: true }; break;
          case '/api/recipes': body = recipes; break;
          case '/api/weekly-plan':
            body = {
              weekStart: url.searchParams.get('weekStart'), updatedAt: 1, shoppingListId: null,
              meals: recipes.map((item, day) => ({ day, recipeId: item.id, recipeTitle: item.title, type: 'dinner', eaten: false })),
            };
            break;
          case '/api/store-sections': body = [{ code: 'A', name: 'Frukt & grönt', position: 0 }]; break;
          case '/api/ingredient-inventory':
          case '/api/pantry-items': body = []; break;
          default:
            unexpected.push(url.pathname);
            return route.abort();
        }
        return route.fulfill({ json: body });
      });
      await page.goto(origin);
      await page.getByRole('heading', { name: /Vad ska vi äta/ }).waitFor();
      const button = page.getByRole('button', { name: 'Markera Soppa som äten' });
      await button.waitFor();
      const cards = page.locator('.bank-card');
      expect(await cards.count()).toBe(2);
      const bounds = await cards.first().boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.width).toBeLessThan(width * 0.75);
      const dimensions = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        viewport: document.documentElement.clientWidth,
      }));
      expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.viewport);
      await button.focus();
      expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')))
        .toBe('Markera Soppa som äten');
      expect(unexpected).toEqual([]);
    } finally {
      await context.close();
    }
  }, 30_000);

  it('lets a mobile user check a combined legacy item and select one original row to edit', async () => {
    if (!browser) throw new Error('Browser did not start');
    const context = await browser.newContext({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(5_000);
      const unexpected: string[] = [];
      const source = [
        { id: 's1', name: 'Morötter', amount: '2', unit: 'st', checked: false, isOffer: false, recipeId: 'r1', recipeTitles: ['Soppa'], position: 0, sectionCode: 'A' },
        { id: 's2', name: 'Morot', amount: '1', unit: 'st', checked: false, isOffer: false, recipeId: 'r2', recipeTitles: ['Pasta'], position: 1, sectionCode: 'A' },
      ];
      const writes: { path: string; body: unknown }[] = [];
      await page.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin) {
          unexpected.push(request.url());
          return route.abort();
        }
        if (!url.pathname.startsWith('/api/')) return route.continue();
        let body: unknown;
        if (request.method() === 'PATCH' && url.pathname === '/api/shopping-lists/l1/items/check-group') {
          const change = request.postDataJSON() as { itemIds: string[]; checked: boolean };
          writes.push({ path: url.pathname, body: change });
          source.forEach((row) => row.checked = change.checked);
          body = { checked: change.checked };
        } else if (request.method() === 'PATCH' && url.pathname === '/api/shopping-list-items/s2') {
          const change = request.postDataJSON() as { name: string; amount: string; unit: string };
          writes.push({ path: url.pathname, body: change });
          Object.assign(source[1], change);
          body = source[1];
        } else if (request.method() === 'GET') {
          switch (url.pathname) {
            case '/api/auth/session': body = { authenticated: true }; break;
            case '/api/recipes': body = recipes; break;
            case '/api/weekly-plan':
              body = { weekStart: url.searchParams.get('weekStart'), updatedAt: 1, shoppingListId: 'l1', meals: [] };
              break;
            case '/api/shopping-lists/l1':
              if (request.headers()['x-shopping-list-groups'] !== '1') unexpected.push('missing grouping capability');
              body = { id: 'l1', title: 'Lista', createdAt: 1, updatedAt: 1, items: [
                { ...source[0], amount: '3', checked: source.every((row) => row.checked), recipeTitles: ['Soppa', 'Pasta'], sourceItems: source },
              ] };
              break;
            case '/api/store-sections': body = [{ code: 'A', name: 'Frukt & grönt', position: 0 }]; break;
            case '/api/ingredient-inventory':
            case '/api/pantry-items': body = []; break;
            default:
              unexpected.push(url.pathname);
              return route.abort();
          }
        } else {
          unexpected.push(`${request.method()} ${url.pathname}`);
          return route.abort();
        }
        return route.fulfill({ json: body });
      });
      await page.goto(origin);
      await page.getByRole('button', { name: 'Inköpslista' }).click();
      await page.locator('.shopping-view').waitFor();
      const unlock = page.getByRole('button', { name: 'Jag vill handla från den äldre listan' });
      if (await unlock.isVisible()) await unlock.click();
      await page.getByRole('button', { name: 'Markera som klar: Morötter' }).click();
      await page.getByRole('button', { name: 'Visa rader för Morötter' }).click();
      await page.getByRole('button', { name: 'Redigera raden Morot Pasta' }).click();
      await page.getByRole('textbox', { name: 'Radens mängd' }).fill('4');
      await page.getByRole('button', { name: 'Spara', exact: true }).click();
      await page.getByText('Ändringen är sparad.').waitFor();
      expect(writes).toEqual([
        { path: '/api/shopping-lists/l1/items/check-group', body: { itemIds: ['s1', 's2'], checked: true } },
        { path: '/api/shopping-list-items/s2', body: { name: 'Morot', amount: '4', unit: 'st' } },
      ]);
      const dimensions = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        viewport: document.documentElement.clientWidth,
      }));
      expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.viewport);
      expect(unexpected).toEqual([]);
    } finally {
      await context.close();
    }
  }, 30_000);
});
