import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { illustrativeOfferCatalog } from '../src/app/offers/offer.examples';

const root = resolve('dist/veckans-mat/browser');
const contentTypes: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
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

  it.each([393, 1024])('persists the selected theme and keeps main views readable at %ipx', async (width) => {
    if (!browser) throw new Error('Browser did not start');
    const context = await browser.newContext({ viewport: { width, height: 900 }, isMobile: width < 620, hasTouch: width < 620, colorScheme: 'dark' });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(5_000);
      let authenticated = false;
      const items = [{ id: 'item', name: 'Morot', amount: '2', unit: 'st', checked: false, isOffer: true, recipeId: 'r1', recipeTitles: ['Soppa'], position: 0, sectionCode: 'A' }];
      await page.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        let body: unknown;
        if (request.method() === 'POST' && url.pathname === '/api/auth/unlock') {
          if ((request.postDataJSON() as { pin: string }).pin !== '12345678') return route.fulfill({ status: 401, json: { error: 'Invalid PIN' } });
          authenticated = true;
          body = { authenticated: true };
        } else if (request.method() === 'POST' && url.pathname === '/api/auth/logout') {
          authenticated = false;
          body = {};
        } else if (request.method() === 'PUT' && url.pathname === '/api/weekly-plan') {
          const change = request.postDataJSON() as { weekStart: string; meals: { recipeId: string; type: string; eaten: boolean }[] };
          body = { weekStart: change.weekStart, updatedAt: 1, shoppingListId: 'l1', meals: change.meals.map((meal, day) => ({ ...meal, day, recipeTitle: recipes.find((item) => item.id === meal.recipeId)?.title })) };
        } else if (request.method() === 'GET') {
          switch (url.pathname) {
            case '/api/auth/session': body = { authenticated }; break;
            case '/api/recipes': body = recipes; break;
            case '/api/weekly-plan': body = { weekStart: url.searchParams.get('weekStart'), updatedAt: null, shoppingListId: 'l1', meals: [] }; break;
            case '/api/shopping-lists/l1': body = { id: 'l1', title: 'Lista', createdAt: 1, updatedAt: 1, items }; break;
            case '/api/store-sections': body = [{ code: 'A', name: 'Frukt & grönt', position: 0 }]; break;
            case '/api/ingredient-inventory': body = [{ name: 'Morot', sectionCode: 'A', recipeCount: 2, shoppingListCount: 1, pantryCount: 0 }]; break;
            case '/api/pantry-items': body = []; break;
            case '/api/offers': body = { catalog: illustrativeOfferCatalog, publishedAt: Date.now(), lastImport: null }; break;
            default: return route.abort();
          }
        } else {
          return route.abort();
        }
        return route.fulfill({ json: body });
      });
      const checkContrast = async (screen: string) => {
        const failures = await page.evaluate(() => {
          const rgb = (color: string) => {
            const values = color.match(/[\d.]+/g)?.map(Number);
            return values && values.length >= 3 ? [values[0], values[1], values[2], values[3] ?? 1] : null;
          };
          const luminance = (color: number[]) => {
            const channels = color.slice(0, 3).map((value) => {
              const channel = value / 255;
              return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
          };
          return Array.from(document.querySelectorAll('body *')).flatMap((element) => {
            if (!Array.from(element.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && /[\p{L}\d]/u.test(node.textContent ?? ''))) return [];
            if (element.closest(':disabled, [inert]')) return [];
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            if (!rect.width || !rect.height || style.visibility !== 'visible' || style.display === 'none') return [];
            const foreground = rgb(style.color);
            if (!foreground || foreground[3] < 1) return [];
            let parent: Element | null = element;
            let background: number[] | null = null;
            while (parent) {
              const color = rgb(getComputedStyle(parent).backgroundColor);
              if (color && color[3] >= 1) { background = color; break; }
              parent = parent.parentElement;
            }
            if (!background) return [];
            const a = luminance(foreground);
            const b = luminance(background);
            const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
            return ratio < 4.5 ? [{ text: (element.textContent ?? '').trim().slice(0, 60), className: element.className, ratio: Math.round(ratio * 100) / 100, foreground: style.color, background }] : [];
          });
        });
        expect(failures, `${screen}: ${JSON.stringify(failures)}`).toEqual([]);
        const brightSurfaces = await page.evaluate(() => Array.from(document.querySelectorAll('body *')).flatMap((element) => {
          if (element.closest('[inert]')) return [];
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          if (!rect.width || !rect.height || style.visibility !== 'visible') return [];
          const color = style.backgroundColor.match(/[\d.]+/g)?.map(Number);
          if (!color || color.length < 3 || (color[3] ?? 1) < 1) return [];
          const channels = color.slice(0, 3).map((value) => {
            const channel = value / 255;
            return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
          });
          const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
          return luminance > 0.4 ? [{ tag: element.tagName, className: element.className, parent: element.parentElement?.className, background: style.backgroundColor }] : [];
        }));
        expect(brightSurfaces, `${screen}: ${JSON.stringify(brightSurfaces)}`).toEqual([]);
      };
      await page.goto(origin);
      await page.getByRole('heading', { name: 'Välkommen hem.' }).waitFor();
      const brand = page.locator('.brand img');
      const brandSource = await brand.getAttribute('src');
      expect(await brand.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
      expect(brandSource).toBe(await page.locator('link[rel="icon"][type="image/svg+xml"]').getAttribute('href'));
      const picker = page.getByRole('group', { name: 'Välj färgtema' });
      const pickerBounds = await picker.boundingBox();
      const cardBounds = await page.locator('.unlock-card').boundingBox();
      expect(pickerBounds).not.toBeNull();
      expect(cardBounds).not.toBeNull();
      expect(pickerBounds!.x + pickerBounds!.width).toBeGreaterThan(width - 40);
      expect(pickerBounds!.y + pickerBounds!.height).toBeLessThan(cardBounds!.y);
      for (const name of ['Ljust', 'Mörkt']) {
        const bounds = await picker.getByRole('button', { name, exact: true }).boundingBox();
        expect(bounds?.width).toBeGreaterThanOrEqual(44);
        expect(bounds?.height).toBeGreaterThanOrEqual(44);
      }
      expect(await page.locator('html').getAttribute('data-theme')).toBe('dark');
      await checkContrast('unlock');
      await page.getByRole('button', { name: 'Ljust' }).click();
      expect(await page.locator('html').getAttribute('data-theme')).toBe('light');
      await page.reload();
      expect(await page.locator('html').getAttribute('data-theme')).toBe('light');
      await page.getByRole('button', { name: 'Mörkt' }).click();
      await page.reload();
      expect(await page.locator('html').getAttribute('data-theme')).toBe('dark');
      expect(await page.locator('meta[name="theme-color"]').getAttribute('content')).toBe('#18191a');
      await page.locator('#family-pin').fill('00000000');
      await page.getByRole('button', { name: /Lås upp kokboken/ }).click();
      await page.getByRole('alert').waitFor();
      await checkContrast('unlock error');
      await page.locator('#family-pin').fill('12345678');
      await page.getByRole('button', { name: /Lås upp kokboken/ }).click();
      await page.getByRole('heading', { name: 'Vad är ni sugna på?' }).waitFor();
      expect(await page.getByRole('group', { name: 'Välj färgtema' }).count()).toBe(0);
      expect(await page.locator('.brand img').getAttribute('src')).toBe(brandSource);
      const lock = page.getByRole('button', { name: 'Lås appen' });
      for (const theme of ['light', 'dark']) {
        await page.evaluate((value) => document.documentElement.dataset['theme'] = value, theme);
        expect(await lock.evaluate((button) => getComputedStyle(button).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
        const bounds = await lock.boundingBox();
        expect(bounds?.height).toBeGreaterThanOrEqual(44);
        expect(bounds?.width).toBeGreaterThanOrEqual(44);
      }
      expect(await page.locator('body').textContent()).not.toContain('✳');
      await page.reload();
      await page.getByRole('heading', { name: 'Vad är ni sugna på?' }).waitFor();
      expect(await page.locator('html').getAttribute('data-theme')).toBe('dark');
      await checkContrast('week');
      await page.getByRole('button', { name: 'Basvaror' }).click();
      await checkContrast('pantry');
      await page.getByRole('button', { name: 'Skapa veckans förslag' }).click();
      await checkContrast('suggestions');
      await page.getByRole('button', { name: 'Godkänn ändringarna' }).click();
      await page.getByRole('button', { name: 'Ändra plan' }).waitFor();
      await checkContrast('accepted plan');
      await page.getByRole('button', { name: 'Inköpslista', exact: true }).click();
      await page.locator('.shopping-view').waitFor();
      const unlock = page.getByRole('button', { name: 'Jag vill handla från den äldre listan' });
      if (await unlock.isVisible()) await unlock.click();
      await page.locator('.aisle-card').waitFor();
      await checkContrast('shopping');
      await page.getByRole('button', { name: 'Redigera Morot' }).click();
      await checkContrast('shopping edit');
      await page.getByRole('button', { name: 'Recept', exact: true }).click();
      await page.locator('.recipe-card').first().waitFor();
      await checkContrast('recipes');
      await page.locator('.recipe-card').first().click();
      await page.getByRole('button', { name: 'Markera som kontrollerat' }).waitFor();
      await checkContrast('recipe detail');
      await page.getByRole('button', { name: 'Recept', exact: true }).click();
      await page.getByRole('button', { name: 'Varor & ingredienser' }).click();
      await page.locator('.inventory-row').waitFor();
      await checkContrast('inventory');
      await page.getByRole('button', { name: 'Recept', exact: true }).click();
      await page.getByRole('button', { name: 'Lägg till recept', exact: true }).click();
      await page.locator('#cook-time').waitFor();
      await checkContrast('editor');
      await page.getByRole('button', { name: 'Erbjudanden', exact: true }).click();
      await page.locator('.offer-card').first().waitFor();
      await checkContrast('offers');
      await page.getByRole('button', { name: 'Importera reklamblad' }).click();
      await page.locator('.offer-upload').waitFor();
      await checkContrast('offer import');
      await page.getByRole('button', { name: 'Lås appen' }).click();
      await page.getByRole('button', { name: 'Ljust' }).click();
      expect(await page.locator('html').getAttribute('data-theme')).toBe('light');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    } finally {
      await context.close();
    }
  }, 30_000);

  it('uses the device light theme when no preference has been saved', async () => {
    if (!browser) throw new Error('Browser did not start');
    const context = await browser.newContext({ colorScheme: 'light' });
    try {
      const page = await context.newPage();
      await page.route('**/api/auth/session', (route) => route.fulfill({ json: { authenticated: false } }));
      await page.goto(origin);
      await page.getByRole('heading', { name: 'Välkommen hem.' }).waitFor();
      expect(await page.locator('html').getAttribute('data-theme')).toBe('light');
      expect(await page.getByRole('button', { name: 'Ljust' }).getAttribute('aria-pressed')).toBe('true');
    } finally {
      await context.close();
    }
  });

  it.each([360, 1024])('serves a decodable favicon for Chrome at %ipx', async (width) => {
    if (!browser) throw new Error('Browser did not start');
    const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: width < 620 });
    try {
      const page = await context.newPage();
      await page.route('**/api/auth/session', (route) => route.fulfill({ json: { authenticated: false } }));
      await page.goto(origin);
      const icons = await page.locator('link[rel="icon"]').evaluateAll((links) =>
        links.map((link) => ({ href: (link as HTMLLinkElement).href, type: (link as HTMLLinkElement).type })));
      expect(icons.map((icon) => icon.type)).toEqual(['image/x-icon', 'image/svg+xml']);
      for (const icon of icons) {
        expect((await page.request.get(icon.href)).ok()).toBe(true);
        const size = await page.evaluate(async (href) => {
          const image = new Image();
          image.src = href;
          await image.decode();
          return { width: image.naturalWidth, height: image.naturalHeight };
        }, icon.href);
        expect(size.width).toBeGreaterThanOrEqual(16);
        expect(size.width).toBe(size.height);
      }
    } finally {
      await context.close();
    }
  }, 30_000);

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

  it.each([360, 393])('chooses a specific recipe in a compact editable card at %ipx', async (width) => {
    if (!browser) throw new Error('Browser did not start');
    const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: true, hasTouch: true });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(5_000);
      const allRecipes = [...recipes, recipe('r3', 'Tacos')];
      let savedMeals: { recipeId: string; type: string; eaten: boolean }[] = [];
      await page.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        let body: unknown;
        if (request.method() === 'POST' && url.pathname === '/api/weekly-plan/unlock') {
          body = { unlocked: true };
        } else if (request.method() === 'PUT' && url.pathname === '/api/weekly-plan') {
          const change = request.postDataJSON() as { weekStart: string; meals: typeof savedMeals };
          savedMeals = change.meals;
          body = { weekStart: change.weekStart, updatedAt: 2, shoppingListId: null, meals: savedMeals.map((meal, day) => ({ ...meal, day, recipeTitle: allRecipes.find((item) => item.id === meal.recipeId)?.title })) };
        } else if (request.method() === 'GET') {
          switch (url.pathname) {
            case '/api/auth/session': body = { authenticated: true }; break;
            case '/api/recipes': body = allRecipes; break;
            case '/api/weekly-plan':
              body = { weekStart: url.searchParams.get('weekStart'), updatedAt: 1, shoppingListId: null, meals: recipes.map((item, day) => ({ day, recipeId: item.id, recipeTitle: item.title, type: 'dinner', eaten: false })) };
              break;
            case '/api/store-sections': body = [{ code: 'A', name: 'Frukt & grönt', position: 0 }]; break;
            case '/api/ingredient-inventory':
            case '/api/pantry-items': body = []; break;
            default: return route.abort();
          }
        } else {
          return route.abort();
        }
        return route.fulfill({ json: body });
      });
      await page.goto(origin);
      await page.getByRole('button', { name: 'Ändra plan' }).click();
      await page.locator('#plan-unlock-pin').fill('12345678');
      await page.getByRole('button', { name: 'Lås upp', exact: true }).click();
      const choice = page.getByRole('combobox', { name: 'Välj recept istället för Soppa' });
      await choice.waitFor();
      const card = page.locator('.bank-card').filter({ has: choice });
      const box = await card.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.width).toBeLessThan(width * 0.5);
      expect(box!.height).toBeLessThan(140);
      const controls = await card.locator('.bank-card-controls > *').all();
      const controlBoxes = await Promise.all(controls.map((control) => control.boundingBox()));
      expect(controlBoxes).toHaveLength(3);
      for (const controlBox of controlBoxes) {
        expect(controlBox).not.toBeNull();
        expect(controlBox!.x).toBeGreaterThanOrEqual(box!.x);
        expect(controlBox!.x + controlBox!.width).toBeLessThanOrEqual(box!.x + box!.width);
        expect(controlBox!.y + controlBox!.height).toBeLessThanOrEqual(box!.y + box!.height);
      }
      expect(controlBoxes[0]!.x + controlBoxes[0]!.width).toBeLessThanOrEqual(controlBoxes[1]!.x);
      expect(controlBoxes[1]!.x + controlBoxes[1]!.width).toBeLessThanOrEqual(controlBoxes[2]!.x);
      expect(await choice.locator('option').allTextContents()).toEqual(['Välj', 'Tacos']);
      await choice.selectOption('r3');
      await page.getByRole('button', { name: 'Godkänn ändringarna' }).click();
      await page.getByRole('button', { name: 'Markera Tacos som äten' }).waitFor();
      expect(savedMeals.map((meal) => meal.recipeId)).toEqual(['r3', 'r2']);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    } finally {
      await context.close();
    }
  }, 30_000);

  it.each([
    { width: 393, theme: 'light' as const },
    { width: 393, theme: 'dark' as const },
    { width: 1024, theme: 'light' as const },
    { width: 1024, theme: 'dark' as const },
  ])('shows the food icon in recipe artwork at $width px in $theme mode', async ({ width, theme }) => {
    if (!browser) throw new Error('Browser did not start');
    const context = await browser.newContext({ viewport: { width, height: 900 }, isMobile: width < 620, hasTouch: width < 620, colorScheme: theme });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(5_000);
      const categories = [
        { type: 'meat', title: 'Kötträtt', icon: '🥩', label: 'Kött' },
        { type: 'chicken', title: 'Kycklingrätt', icon: '🍗', label: 'Kyckling' },
        { type: 'fish', title: 'Fiskrätt', icon: '🐟', label: 'Fisk' },
        { type: 'vegetarian', title: 'Vegetarisk rätt', icon: '🌿', label: 'Vegetariskt' },
        { type: 'vegan', title: 'Vegansk rätt', icon: '🌱', label: 'Veganskt' },
        { type: 'other', title: 'Annan rätt', icon: '🍽', label: 'Övrigt' },
      ];
      const allRecipes = categories.map((item, index) => ({ ...recipe(`r${index}`, item.title), foodType: item.type, favorite: index === 0, confirmed: index === 0 }));
      await page.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        if (request.method() !== 'GET') return route.abort();
        let body: unknown;
        switch (url.pathname) {
          case '/api/auth/session': body = { authenticated: true }; break;
          case '/api/recipes': body = allRecipes; break;
          case '/api/weekly-plan': body = { weekStart: url.searchParams.get('weekStart'), updatedAt: null, shoppingListId: null, meals: [] }; break;
          case '/api/store-sections': body = [{ code: 'A', name: 'Frukt & grönt', position: 0 }]; break;
          case '/api/ingredient-inventory':
          case '/api/pantry-items': body = []; break;
          default: return route.abort();
        }
        return route.fulfill({ json: body });
      });
      await page.goto(origin);
      await page.getByRole('button', { name: 'Recept', exact: true }).click();
      await page.locator('.recipe-card').first().waitFor();
      for (const item of categories) {
        const card = page.locator('.recipe-card').filter({ has: page.getByRole('heading', { name: item.title, exact: true }) });
        const art = card.locator('.recipe-art');
        const icon = card.locator('.recipe-art-symbol');
        expect(await icon.textContent()).toBe(item.icon);
        expect(await icon.getAttribute('aria-hidden')).toBe('true');
        expect(await card.locator('.recipe-meta').textContent()).toContain(item.label);
        expect(await card.locator('.recipe-type-icon').count()).toBe(0);
        const artBox = await art.boundingBox();
        const iconBox = await icon.boundingBox();
        expect(artBox && iconBox).toBeTruthy();
        expect(iconBox!.x).toBeGreaterThanOrEqual(artBox!.x);
        expect(iconBox!.x + iconBox!.width).toBeLessThanOrEqual(artBox!.x + artBox!.width);
        expect(iconBox!.y + iconBox!.height).toBeLessThanOrEqual(artBox!.y + artBox!.height);
      }
      const firstCard = page.locator('.recipe-card').filter({ has: page.getByRole('heading', { name: 'Kötträtt', exact: true }) });
      expect(await firstCard.locator('.recipe-status-favorite').count()).toBe(1);
      expect(await firstCard.locator('.recipe-status-confirmed').count()).toBe(1);
      await firstCard.click();
      await page.getByRole('heading', { name: 'Kötträtt', exact: true }).waitFor();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    } finally {
      await context.close();
    }
  }, 30_000);

  it.each([360, 393, 1024, 1440])('keeps inventory fields aligned and editable at %ipx', async (width) => {
    if (!browser) throw new Error('Browser did not start');
    const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: width < 620, hasTouch: width < 620 });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(5_000);
      let item = { name: 'Morot', sectionCode: 'A', recipeCount: 2, shoppingListCount: 1, pantryCount: 0 };
      let saved: unknown;
      await page.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        let body: unknown;
        if (request.method() === 'PATCH' && url.pathname === '/api/ingredient-inventory') {
          saved = request.postDataJSON();
          const change = saved as { name: string; sectionCode: string };
          item = { ...item, name: change.name, sectionCode: change.sectionCode };
          body = item;
        } else if (request.method() === 'GET') {
          switch (url.pathname) {
            case '/api/auth/session': body = { authenticated: true }; break;
            case '/api/recipes': body = recipes; break;
            case '/api/weekly-plan': body = { weekStart: url.searchParams.get('weekStart'), updatedAt: null, shoppingListId: null, meals: [] }; break;
            case '/api/store-sections': body = [{ code: 'A', name: 'Frukt & grönt', position: 0 }, { code: 'B', name: 'Mejeri', position: 1 }]; break;
            case '/api/ingredient-inventory': body = [item]; break;
            case '/api/pantry-items': body = []; break;
            default: return route.abort();
          }
        } else {
          return route.abort();
        }
        return route.fulfill({ json: body });
      });
      await page.goto(origin);
      await page.getByRole('button', { name: 'Recept', exact: true }).click();
      await page.getByRole('button', { name: 'Varor & ingredienser' }).click();
      const row = page.locator('.inventory-row');
      await row.waitFor();
      const name = row.getByRole('textbox', { name: 'Namn på Morot' });
      const section = row.getByRole('combobox', { name: 'Avdelning för Morot' });
      const save = row.getByRole('button', { name: 'Spara ändringar för Morot' });
      const nameBox = await name.boundingBox();
      const sectionBox = await section.boundingBox();
      const saveBox = await save.boundingBox();
      const labelBox = await row.locator('.inventory-section span').boundingBox();
      const countBox = await row.locator('.inventory-item-name small').boundingBox();
      const rowBox = await row.boundingBox();
      expect(nameBox && sectionBox && saveBox && labelBox && countBox && rowBox).toBeTruthy();
      if (width > 620) {
        expect(Math.abs(nameBox!.y - sectionBox!.y)).toBeLessThan(1);
        expect(Math.abs(nameBox!.y - saveBox!.y)).toBeLessThan(1);
        expect(labelBox!.y).toBeGreaterThanOrEqual(sectionBox!.y + sectionBox!.height);
        expect(countBox!.y).toBeGreaterThanOrEqual(nameBox!.y + nameBox!.height);
        expect(rowBox!.height).toBeLessThan(80);
      } else {
        expect(labelBox!.y + labelBox!.height).toBeLessThanOrEqual(sectionBox!.y);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      await section.selectOption('B');
      await save.click();
      await page.getByText('Varan är uppdaterad i recept och inköpslistor.').waitFor();
      expect(saved).toEqual({ currentName: 'Morot', name: 'Morot', sectionCode: 'B' });
    } finally {
      await context.close();
    }
  }, 30_000);

  it.each([360, 393, 1024])('keeps recipe time and servings fields aligned at %ipx', async (width) => {
    if (!browser) throw new Error('Browser did not start');
    const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: width < 620, hasTouch: width < 620 });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(5_000);
      await page.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        if (request.method() !== 'GET') return route.abort();
        let body: unknown;
        switch (url.pathname) {
          case '/api/auth/session': body = { authenticated: true }; break;
          case '/api/recipes': body = recipes; break;
          case '/api/weekly-plan': body = { weekStart: url.searchParams.get('weekStart'), updatedAt: null, shoppingListId: null, meals: [] }; break;
          case '/api/store-sections': body = [{ code: 'A', name: 'Frukt & grönt', position: 0 }]; break;
          case '/api/ingredient-inventory':
          case '/api/pantry-items': body = []; break;
          default: return route.abort();
        }
        return route.fulfill({ json: body });
      });
      await page.goto(origin);
      await page.getByRole('button', { name: 'Recept', exact: true }).click();
      await page.getByRole('button', { name: 'Lägg till recept', exact: true }).click();
      const time = page.locator('#cook-time');
      const servings = page.locator('#servings');
      await time.waitFor();
      expect(await page.locator('#prep-time').count()).toBe(0);
      const timeBox = await time.boundingBox();
      const servingsBox = await servings.boundingBox();
      expect(timeBox).not.toBeNull();
      expect(servingsBox).not.toBeNull();
      expect(Math.abs(timeBox!.y - servingsBox!.y)).toBeLessThan(1);
      expect(timeBox!.x + timeBox!.width).toBeLessThan(servingsBox!.x);
      expect(timeBox!.width).toBeGreaterThan(80);
      expect(servingsBox!.width).toBeGreaterThan(80);
      await time.fill('45');
      await servings.fill('4');
      expect(await time.inputValue()).toBe('45');
      expect(await servings.inputValue()).toBe('4');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    } finally {
      await context.close();
    }
  }, 30_000);

  it.each([360, 393, 1024])('makes offer markers clear without expanding shopping rows at %ipx', async (width) => {
    if (!browser) throw new Error('Browser did not start');
    const context = await browser.newContext({ viewport: { width, height: 800 }, isMobile: width < 620, hasTouch: width < 620 });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(5_000);
      const items = [
        { id: 'offer', name: 'Ekologisk mjölk med extra långt varunamn', amount: '2', unit: 'st', checked: false, isOffer: true, recipeId: null, position: 0, sectionCode: 'A' },
        { id: 'checked', name: 'Yoghurt', amount: '1', unit: 'st', checked: true, isOffer: true, recipeId: null, position: 1, sectionCode: 'A' },
        { id: 'regular', name: 'Smör', amount: '1', unit: 'st', checked: false, isOffer: false, recipeId: null, position: 2, sectionCode: 'A' },
      ];
      await page.route('**/*', async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        if (!url.pathname.startsWith('/api/')) return route.continue();
        if (request.method() !== 'GET') return route.abort();
        let body: unknown;
        switch (url.pathname) {
          case '/api/auth/session': body = { authenticated: true }; break;
          case '/api/recipes': body = recipes; break;
          case '/api/weekly-plan': body = { weekStart: url.searchParams.get('weekStart'), updatedAt: 1, shoppingListId: 'l1', meals: [] }; break;
          case '/api/shopping-lists/l1': body = { id: 'l1', title: 'Lista', createdAt: 1, updatedAt: 1, items }; break;
          case '/api/store-sections': body = [{ code: 'A', name: 'Frukt & grönt', position: 0 }]; break;
          case '/api/ingredient-inventory':
          case '/api/pantry-items': body = []; break;
          default: return route.abort();
        }
        return route.fulfill({ json: body });
      });
      await page.goto(origin);
      await page.getByRole('button', { name: 'Inköpslista' }).click();
      const unlock = page.getByRole('button', { name: 'Jag vill handla från den äldre listan' });
      if (await unlock.isVisible()) await unlock.click();
      const rows = page.locator('.aisle-card li');
      await rows.first().waitFor();
      expect(await page.locator('.offer-item-badge').count()).toBe(2);
      expect(await rows.filter({ hasText: 'Yoghurt' }).locator('.offer-item-badge').getAttribute('aria-label')).toBe('Erbjudande');
      expect(await rows.filter({ hasText: 'Smör' }).locator('.offer-item-badge').count()).toBe(0);
      const dimensions = async () => Promise.all((await rows.all()).map(async (row) => ({
        row: await row.boundingBox(), name: await row.locator('.item-main strong').boundingBox(),
      })));
      const current = await dimensions();
      const oldStyle = await page.addStyleTag({ content: '.offer-item-badge{width:auto;height:auto;flex:0 0 auto;display:inline;padding:2px 5px;background:#eff2e9;color:#687b55;font-size:8px;line-height:1.2}' });
      const previous = await dimensions();
      await oldStyle.evaluate((element) => element.remove());
      for (let i = 0; i < items.length; i++) {
        expect(current[i].row!.height).toBeLessThanOrEqual(previous[i].row!.height);
        expect(current[i].name!.width).toBeGreaterThanOrEqual(previous[i].name!.width - 1);
      }
      const badge = page.locator('.offer-item-badge').first();
      const badgeBox = await badge.boundingBox();
      expect(badgeBox!.width).toBeLessThanOrEqual(17);
      expect(badgeBox!.height).toBeLessThanOrEqual(16);
      const badgeStyle = await badge.evaluate((element) => {
        const style = getComputedStyle(element);
        const luminance = (color: string) => {
          const channels = color.match(/\d+/g)!.slice(0, 3).map((value) => {
            const channel = Number(value) / 255;
            return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
        };
        const foreground = luminance(style.color);
        const background = luminance(style.backgroundColor);
        return { contrast: (Math.max(foreground, background) + 0.05) / (Math.min(foreground, background) + 0.05), fontSize: parseFloat(style.fontSize) };
      });
      expect(badgeStyle.contrast).toBeGreaterThanOrEqual(4.5);
      expect(badgeStyle.fontSize).toBeGreaterThan(8);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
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
