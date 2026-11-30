import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './worker.js';

const migrations = readdirSync('migrations').filter((name) => name.endsWith('.sql')).sort();
let database;

function applyMigrations(start = 0, end = migrations.length) {
  for (const name of migrations.slice(start, end)) {
    database.exec(readFileSync(`migrations/${name}`, 'utf8'));
  }
}

function createDb() {
  return {
    prepare(sql) {
      let values = [];
      return {
        bind(...args) {
          values = args;
          return this;
        },
        async first() {
          return database.prepare(sql).get(...values) ?? null;
        },
        async all() {
          return { results: database.prepare(sql).all(...values) };
        },
        async run() {
          const result = database.prepare(sql).run(...values);
          return { meta: { changes: Number(result.changes) } };
        },
      };
    },
    async batch(statements) {
      database.exec('BEGIN');
      try {
        const result = [];
        for (const statement of statements) result.push(await statement.run());
        database.exec('COMMIT');
        return result;
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

function createClient(db = createDb(), groupLegacyItems = true) {
  const env = { DB: db, FAMILY_PIN: '12345678' };
  let cookie = '';
  return async (method, path, body) => {
    const response = await worker.fetch(new Request(`https://example.test${path}`, {
      method,
      headers: { Cookie: cookie, 'Content-Type': 'application/json', ...(groupLegacyItems ? { 'X-Shopping-List-Groups': '1' } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }), env);
    const setCookie = response.headers.get('Set-Cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    return { status: response.status, body: await response.json() };
  };
}

afterEach(() => {
  database?.close();
  database = undefined;
});

describe('preservation of family data', () => {
  it('keeps the session and PIN confirmation contracts intact', async () => {
    database = new DatabaseSync(':memory:');
    applyMigrations();
    const request = createClient();
    expect((await request('GET', '/api/auth/session')).body).toEqual({ authenticated: false });
    expect((await request('POST', '/api/auth/unlock', { pin: '87654321' })).status).toBe(401);
    expect((await request('POST', '/api/auth/unlock', { pin: '12345678' })).status).toBe(200);
    expect((await request('GET', '/api/auth/session')).body).toEqual({ authenticated: true });
    expect((await request('POST', '/api/weekly-plan/unlock', { pin: '87654321' })).status).toBe(401);
    expect((await request('POST', '/api/weekly-plan/unlock', { pin: '12345678' })).body)
      .toEqual({ unlocked: true });
    expect((await request('POST', '/api/auth/logout', {})).body).toEqual({ authenticated: false });
    expect((await request('GET', '/api/recipes')).status).toBe(401);
  });

  it('upgrades an existing recipe and plan without losing their records', () => {
    database = new DatabaseSync(':memory:');
    applyMigrations(0, 2);
    database.exec(`
      INSERT INTO recipes (id, title, created_at, updated_at) VALUES ('r1', 'Soppa', 1, 2);
      INSERT INTO recipe_ingredients (id, recipe_id, name, amount, unit, position)
        VALUES ('i1', 'r1', 'Morot', '2', 'st', 0);
      INSERT INTO weekly_plans (week_start, updated_at) VALUES ('2026-11-30', 2);
      INSERT INTO weekly_plan_meals (week_start, day_of_week, recipe_id)
        VALUES ('2026-11-30', 3, 'r1');
    `);

    applyMigrations(2);

    expect(database.prepare('SELECT title FROM recipes WHERE id = ?').get('r1').title).toBe('Soppa');
    expect(database.prepare('SELECT name, amount FROM recipe_ingredients WHERE id = ?').get('i1'))
      .toMatchObject({ name: 'Morot', amount: '2' });
    expect(database.prepare('SELECT position, recipe_id, meal_type, eaten FROM weekly_plan_meals').get())
      .toMatchObject({ position: 3, recipe_id: 'r1', meal_type: 'dinner', eaten: 0 });
  });

  it('preserves existing family records when upgrading the pre-offers schema', () => {
    database = new DatabaseSync(':memory:');
    applyMigrations(0, 10);
    database.exec(`
      INSERT INTO recipes (id, title, created_at, updated_at) VALUES ('r1', 'Soppa', 1, 2);
      INSERT INTO recipe_ingredients (id, recipe_id, name, amount, unit, position, section_code)
        VALUES ('i1', 'r1', 'Morot', '2', 'st', 0, 'A');
      INSERT INTO shopping_lists (id, title, created_at, updated_at) VALUES ('l1', 'Veckan', 1, 2);
      INSERT INTO shopping_list_items (id, list_id, name, amount, unit, checked, position, section_code)
        VALUES ('s1', 'l1', 'Bröd', '1', 'st', 1, 0, 'A');
      INSERT INTO weekly_plans (week_start, updated_at, shopping_list_id) VALUES ('2026-11-30', 2, 'l1');
      INSERT INTO weekly_plan_meals (week_start, position, recipe_id, meal_type, eaten)
        VALUES ('2026-11-30', 0, 'r1', 'dinner', 1);
      INSERT INTO pantry_items (id, name, amount, unit, section_code, position)
        VALUES ('p1', 'Mjöl', '1', 'kg', 'A', 0);
      INSERT INTO ingredient_section_memory (ingredient_key, section_code, updated_at) VALUES ('morot', 'A', 2);
    `);

    applyMigrations(10);

    expect(database.prepare('SELECT title FROM recipes WHERE id = ?').get('r1').title).toBe('Soppa');
    expect(database.prepare('SELECT name, amount, section_code FROM recipe_ingredients WHERE id = ?').get('i1'))
      .toMatchObject({ name: 'Morot', amount: '2', section_code: 'A' });
    expect(database.prepare('SELECT name, checked, is_offer FROM shopping_list_items WHERE id = ?').get('s1'))
      .toMatchObject({ name: 'Bröd', checked: 1, is_offer: 0 });
    expect(database.prepare('SELECT shopping_list_id FROM weekly_plans WHERE week_start = ?').get('2026-11-30').shopping_list_id).toBe('l1');
    expect(database.prepare('SELECT recipe_id, eaten FROM weekly_plan_meals').get())
      .toMatchObject({ recipe_id: 'r1', eaten: 1 });
    expect(database.prepare('SELECT name, amount FROM pantry_items WHERE id = ?').get('p1'))
      .toMatchObject({ name: 'Mjöl', amount: '1' });
    expect(database.prepare('SELECT section_code FROM ingredient_section_memory WHERE ingredient_key = ?').get('morot').section_code).toBe('A');
  });

  it('preserves a saved recipe and manual checked items across ordinary list reads', async () => {
    database = new DatabaseSync(':memory:');
    applyMigrations();
    const request = createClient();
    expect((await request('GET', '/api/recipes')).status).toBe(401);
    expect((await request('POST', '/api/auth/unlock', { pin: '12345678' })).status).toBe(200);
    const recipe = await request('POST', '/api/recipes', {
      title: 'Soppa', ingredients: [{ name: 'Morot', amount: '2', unit: 'st', sectionCode: 'A' }],
      steps: ['Koka'], mealKind: 'dinner', foodType: 'vegetarian', difficulty: 'easy',
    });
    expect(recipe.status).toBe(201);
    const plan = await request('PUT', '/api/weekly-plan', {
      weekStart: '2026-11-30', meals: [{ recipeId: recipe.body.id, type: 'dinner' }],
    });
    expect(plan.status).toBe(200);
    const eaten = await request('PATCH', '/api/weekly-plan/meal', {
      weekStart: '2026-11-30', position: 0, eaten: true,
    });
    expect(eaten.status).toBe(200);
    expect(eaten.body.meals).toEqual([expect.objectContaining({ recipeId: recipe.body.id, eaten: true })]);
    expect((await request('PATCH', '/api/weekly-plan/meal', {
      weekStart: '2026-11-30', position: 1, eaten: false,
    })).status).toBe(404);
    expect((await request('PATCH', '/api/weekly-plan/meal', {
      weekStart: '2026-11-30', position: 0, eaten: false,
    })).status).toBe(200);
    const list = await request('POST', '/api/weekly-plan/shopping-list', { weekStart: '2026-11-30' });
    expect(list.status).toBe(201);
    const invalidPlan = await request('PUT', '/api/weekly-plan', {
      weekStart: '2026-11-30', pin: '12345678',
      meals: [{ recipeId: recipe.body.id, type: 'dinner', eaten: 'yes' }],
    });
    expect(invalidPlan.status).toBe(400);
    expect((await request('GET', '/api/weekly-plan?weekStart=2026-11-30')).body)
      .toMatchObject({ shoppingListId: list.body.id, meals: [{ recipeId: recipe.body.id, eaten: false }] });
    const added = await request('POST', `/api/shopping-lists/${list.body.id}/items`, {
      name: 'Bröd', amount: '1', unit: 'st', isOffer: true,
    });
    expect(added.status).toBe(201);
    expect((await request('PATCH', `/api/shopping-list-items/${added.body.id}`, { checked: true })).status).toBe(200);

    const before = database.prepare('SELECT * FROM shopping_list_items ORDER BY id').all();
    const loaded = await request('GET', `/api/shopping-lists/${list.body.id}`);
    expect(loaded.status).toBe(200);
    expect(loaded.body.items).toContainEqual(expect.objectContaining({
      id: added.body.id, name: 'Bröd', checked: true, isOffer: true,
    }));
    expect(database.prepare('SELECT * FROM shopping_list_items ORDER BY id').all()).toEqual(before);
    expect((await request('GET', `/api/recipes/${recipe.body.id}`)).body)
      .toMatchObject({ title: 'Soppa', ingredients: [{ name: 'Morot', amount: '2' }] });
    const invalidUpdate = await request('PUT', `/api/recipes/${recipe.body.id}`, {
      title: '', ingredients: [], steps: [],
    });
    expect(invalidUpdate.status).toBe(400);
    expect((await request('GET', `/api/recipes/${recipe.body.id}`)).body)
      .toMatchObject({ title: 'Soppa', ingredients: [{ name: 'Morot', amount: '2' }] });
  });

  it('groups legacy recipe items on read without rewriting them and checks the whole group', async () => {
    database = new DatabaseSync(':memory:');
    applyMigrations();
    database.exec(`
      INSERT INTO recipes (id, title, created_at, updated_at) VALUES ('r1', 'Soppa', 1, 2), ('r2', 'Gryta', 1, 2);
      INSERT INTO shopping_lists (id, title, created_at, updated_at) VALUES ('l1', 'Veckan', 1, 2);
      INSERT INTO weekly_plans (week_start, updated_at, shopping_list_id) VALUES ('2026-11-30', 2, 'l1');
      INSERT INTO shopping_list_items (id, list_id, name, amount, unit, checked, recipe_id, position, section_code, is_offer) VALUES
        ('s1', 'l1', 'Morötter', '2', 'st', 1, 'r1', 0, 'A', 1),
        ('s2', 'l1', 'Morot', '500', 'g', 0, 'r2', 1, '', 0),
        ('s3', 'l1', 'Bröd', '1', 'st', 0, NULL, 2, '', 1);
    `);
    const request = createClient();
    await request('POST', '/api/auth/unlock', { pin: '12345678' });
    const before = database.prepare('SELECT * FROM shopping_list_items ORDER BY id').all();
    const listBefore = database.prepare('SELECT * FROM shopping_lists').all();
    const loaded = await request('GET', '/api/shopping-lists/l1');
    expect(loaded.status).toBe(200);
    expect(loaded.body.items).toHaveLength(2);
    expect(loaded.body.items[0]).toMatchObject({
      name: 'Morötter', amount: '2 st + 500 g', checked: false, isOffer: true,
      recipeTitles: ['Soppa', 'Gryta'],
      sourceItems: [{ id: 's1', checked: true }, { id: 's2', checked: false }],
    });
    expect(database.prepare('SELECT * FROM shopping_list_items ORDER BY id').all()).toEqual(before);
    expect(database.prepare('SELECT * FROM shopping_lists').all()).toEqual(listBefore);
    const olderClient = createClient(createDb(), false);
    await olderClient('POST', '/api/auth/unlock', { pin: '12345678' });
    const legacyResponse = await olderClient('GET', '/api/shopping-lists/l1');
    expect(legacyResponse.body.items.map((item) => item.id)).toEqual(['s1', 's2', 's3']);
    const legacyCreation = await olderClient('POST', '/api/weekly-plan/shopping-list', { weekStart: '2026-11-30' });
    expect(legacyCreation.body.items.map((item) => item.id)).toEqual(['s1', 's2', 's3']);
    expect(database.prepare('SELECT * FROM shopping_list_items ORDER BY id').all()).toEqual(before);
    expect((await request('PATCH', '/api/shopping-lists/l1/items/check-group', {
      itemIds: ['s1', 's3'], checked: true,
    })).status).toBe(409);
    expect(database.prepare('SELECT * FROM shopping_list_items ORDER BY id').all()).toEqual(before);
    expect((await request('PATCH', '/api/shopping-lists/l1/items/check-group', {
      itemIds: ['s1', 's2'], checked: true,
    })).status).toBe(200);
    const after = database.prepare('SELECT * FROM shopping_list_items ORDER BY id').all();
    expect(after).toEqual(before.map((item) => item.id === 's2' ? { ...item, checked: 1 } : item));
    expect((await request('GET', '/api/shopping-lists/l1')).body.items[0])
      .toMatchObject({ checked: true, sourceItems: [{ id: 's1', checked: true }, { id: 's2', checked: true }] });
    expect((await request('PATCH', '/api/shopping-list-items/s2', { name: 'Tomat', amount: '3' })).status).toBe(200);
    const edited = database.prepare('SELECT * FROM shopping_list_items ORDER BY id').all();
    expect(edited[0]).toEqual(after[0]);
    expect(edited[1]).toMatchObject({ id: 's2', name: 'Tomat', amount: '3', checked: 1, recipe_id: 'r2' });
    expect(edited[2]).toEqual(after[2]);
    const reloaded = await request('GET', '/api/shopping-lists/l1');
    expect(reloaded.body.items.map((item) => item.name)).toEqual(['Morötter', 'Tomat', 'Bröd']);
    expect(database.prepare('SELECT * FROM shopping_list_items ORDER BY id').all()).toEqual(edited);
    expect((await request('DELETE', '/api/shopping-list-items/s2')).status).toBe(200);
    expect(database.prepare('SELECT * FROM shopping_list_items ORDER BY id').all()).toEqual([edited[0], edited[2]]);
  });

  it('updates pantry items without changing unrelated items or accepting invalid sections', async () => {
    database = new DatabaseSync(':memory:');
    applyMigrations();
    const request = createClient();
    await request('POST', '/api/auth/unlock', { pin: '12345678' });
    const flour = await request('POST', '/api/pantry-items', {
      name: 'Mjöl', amount: '1', unit: 'kg', sectionCode: 'A',
    });
    const milk = await request('POST', '/api/pantry-items', {
      name: 'Mjölk', amount: '', unit: '', sectionCode: '',
    });
    expect(flour.status).toBe(201);
    expect(milk.status).toBe(201);

    expect((await request('PATCH', `/api/pantry-items/${flour.body.id}`, {
      amount: '2', sectionCode: 'Z',
    })).status).toBe(400);
    expect((await request('PATCH', `/api/pantry-items/${flour.body.id}`, { amount: '2' })).body)
      .toMatchObject({ id: flour.body.id, name: 'Mjöl', amount: '2', unit: 'kg', sectionCode: 'A' });
    expect((await request('GET', '/api/pantry-items')).body).toEqual([
      expect.objectContaining({ id: flour.body.id, name: 'Mjöl', amount: '2', sectionCode: 'A' }),
      expect.objectContaining({ id: milk.body.id, name: 'Mjölk', amount: '', sectionCode: '' }),
    ]);
  });

  it('does not change remembered sections when a recipe update cannot be saved', async () => {
    database = new DatabaseSync(':memory:');
    applyMigrations();
    const request = createClient();
    await request('POST', '/api/auth/unlock', { pin: '12345678' });

    const result = await request('PUT', '/api/recipes/missing-recipe', {
      title: 'Soppa', ingredients: [{ name: 'Morot', amount: '2', unit: 'st', sectionCode: 'A' }],
      steps: ['Koka'], mealKind: 'dinner', foodType: 'vegetarian', difficulty: 'easy',
    });

    expect(result.status).toBe(404);
    expect(database.prepare('SELECT * FROM ingredient_section_memory').all()).toEqual([]);
  });

  it('rolls back remembered sections and recipe data if a recipe batch fails', async () => {
    database = new DatabaseSync(':memory:');
    applyMigrations();
    const db = createDb();
    const batch = db.batch;
    let failNextBatch = false;
    db.batch = (statements) => {
      if (!failNextBatch) return batch(statements);
      failNextBatch = false;
      return batch([...statements, db.prepare('INSERT INTO nonexistent_table VALUES (1)')]);
    };
    const request = createClient(db);
    await request('POST', '/api/auth/unlock', { pin: '12345678' });
    failNextBatch = true;
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const result = await request('POST', '/api/recipes', {
        title: 'Soppa', ingredients: [{ name: 'Morot', amount: '2', unit: 'st', sectionCode: 'A' }],
        steps: ['Koka'], mealKind: 'dinner', foodType: 'vegetarian', difficulty: 'easy',
      });
      expect(result.status).toBe(500);
      expect(database.prepare('SELECT * FROM ingredient_section_memory').all()).toEqual([]);
      expect(database.prepare('SELECT * FROM recipes').all()).toEqual([]);
      expect(database.prepare('SELECT * FROM recipe_ingredients').all()).toEqual([]);
    } finally {
      log.mockRestore();
    }
  });

  it('keeps the existing shopping list and its contents when the weekly plan changes', async () => {
    database = new DatabaseSync(':memory:');
    applyMigrations();
    const request = createClient();
    await request('POST', '/api/auth/unlock', { pin: '12345678' });
    const makeRecipe = (title, name) => request('POST', '/api/recipes', {
      title, ingredients: [{ name, amount: '1', unit: 'st' }], steps: ['Koka'],
      mealKind: 'dinner', foodType: 'vegetarian', difficulty: 'easy',
    });
    const first = await makeRecipe('Soppa', 'Morot');
    const second = await makeRecipe('Pasta', 'Tomat');
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect((await request('PUT', '/api/weekly-plan', {
      weekStart: '2026-11-30', meals: [{ recipeId: first.body.id, type: 'dinner' }],
    })).status).toBe(200);
    const list = await request('POST', '/api/weekly-plan/shopping-list', { weekStart: '2026-11-30' });
    expect(list.status).toBe(201);
    const manual = await request('POST', `/api/shopping-lists/${list.body.id}/items`, {
      name: 'Bröd', amount: '2', unit: 'st', isOffer: true,
    });
    expect(manual.status).toBe(201);
    expect((await request('PATCH', `/api/shopping-list-items/${manual.body.id}`, { checked: true })).status).toBe(200);
    const previousItems = database.prepare('SELECT * FROM shopping_list_items WHERE list_id = ? ORDER BY id').all(list.body.id);

    const updated = await request('PUT', '/api/weekly-plan', {
      weekStart: '2026-11-30', pin: '12345678',
      meals: [{ recipeId: second.body.id, type: 'dinner' }],
    });

    expect(updated.status).toBe(200);
    expect(updated.body.shoppingListId).toBe(list.body.id);
    expect(database.prepare('SELECT * FROM shopping_list_items WHERE list_id = ? ORDER BY id').all(list.body.id))
      .toEqual(previousItems);
    const currentList = await request('POST', '/api/weekly-plan/shopping-list', { weekStart: '2026-11-30' });
    expect(currentList.status).toBe(200);
    expect(currentList.body.id).toBe(list.body.id);
    expect(currentList.body.items).toContainEqual(expect.objectContaining({
      id: manual.body.id, name: 'Bröd', amount: '2', checked: true, isOffer: true,
    }));
    expect(database.prepare('SELECT COUNT(*) AS count FROM shopping_lists').get().count).toBe(1);
  });

  it('does not create a second list when another request links one first', async () => {
    database = new DatabaseSync(':memory:');
    applyMigrations();
    const db = createDb();
    const batch = db.batch;
    let anotherRequestWins = false;
    db.batch = (statements) => {
      if (anotherRequestWins) {
        anotherRequestWins = false;
        database.exec(`
          INSERT INTO shopping_lists (id, title, created_at, updated_at) VALUES ('winner', 'Veckan', 1, 2);
          INSERT INTO shopping_list_items (id, list_id, name, amount, unit, checked, position, section_code)
            VALUES ('manual', 'winner', 'Bröd', '1', 'st', 1, 0, 'A');
          UPDATE weekly_plans SET shopping_list_id = 'winner' WHERE week_start = '2026-11-30';
        `);
      }
      return batch(statements);
    };
    const request = createClient(db);
    await request('POST', '/api/auth/unlock', { pin: '12345678' });
    const recipe = await request('POST', '/api/recipes', {
      title: 'Soppa', ingredients: [{ name: 'Morot', amount: '2', unit: 'st' }], steps: ['Koka'],
    });
    await request('PUT', '/api/weekly-plan', {
      weekStart: '2026-11-30', meals: [{ recipeId: recipe.body.id, type: 'dinner' }],
    });
    anotherRequestWins = true;

    const list = await request('POST', '/api/weekly-plan/shopping-list', { weekStart: '2026-11-30' });

    expect(list.status).toBe(200);
    expect(list.body).toMatchObject({ id: 'winner', items: [{ id: 'manual', name: 'Bröd', checked: true }] });
    expect(database.prepare('SELECT id FROM shopping_lists').all()).toEqual([{ id: 'winner' }]);
    expect(database.prepare('SELECT shopping_list_id FROM weekly_plans').get().shopping_list_id).toBe('winner');
  });

  it('still regenerates the same list and preserves matching checks when explicitly requested', async () => {
    database = new DatabaseSync(':memory:');
    applyMigrations();
    const request = createClient();
    await request('POST', '/api/auth/unlock', { pin: '12345678' });
    const recipe = await request('POST', '/api/recipes', {
      title: 'Soppa', ingredients: [{ name: 'Morot', amount: '2', unit: 'st' }], steps: ['Koka'],
    });
    await request('PUT', '/api/weekly-plan', {
      weekStart: '2026-11-30', meals: [{ recipeId: recipe.body.id, type: 'dinner' }],
    });
    const list = await request('POST', '/api/weekly-plan/shopping-list', { weekStart: '2026-11-30' });
    await request('PATCH', `/api/shopping-list-items/${list.body.items[0].id}`, { checked: true });
    await request('POST', `/api/shopping-lists/${list.body.id}/items`, { name: 'Bröd', isOffer: true });

    const regenerated = await request('POST', '/api/weekly-plan/shopping-list', {
      weekStart: '2026-11-30', regenerate: true,
    });

    expect(regenerated.status).toBe(200);
    expect(regenerated.body.id).toBe(list.body.id);
    expect(regenerated.body.items).toEqual([expect.objectContaining({ name: 'Morot', checked: true })]);
    expect(database.prepare('SELECT COUNT(*) AS count FROM shopping_lists').get().count).toBe(1);
  });

  it('combines compatible Swedish quantities and retains incompatible amounts', async () => {
    database = new DatabaseSync(':memory:');
    applyMigrations();
    const request = createClient();
    await request('POST', '/api/auth/unlock', { pin: '12345678' });
    const ingredients = [
      [
        { name: 'Morötter', amount: '2', unit: 'st' },
        { name: 'Mjölk', amount: '5', unit: 'dl' },
        { name: 'Ägg', amount: '½', unit: 'st' },
      ],
      [
        { name: 'Morot', amount: '500', unit: 'g' },
        { name: 'Mjölk', amount: '500', unit: 'ml' },
        { name: 'Ägg', amount: '1 1/2', unit: 'stycken' },
      ],
    ];
    const recipes = [];
    for (const [index, items] of ingredients.entries()) {
      const recipe = await request('POST', '/api/recipes', {
        title: `Recept ${index + 1}`, ingredients: items, steps: ['Koka'],
        mealKind: 'dinner', foodType: 'vegetarian', difficulty: 'easy',
      });
      expect(recipe.status).toBe(201);
      recipes.push(recipe.body);
    }
    const collection = await request('GET', '/api/recipes');
    expect(collection.status).toBe(200);
    for (const [index, recipe] of recipes.entries()) {
      const saved = collection.body.find((item) => item.id === recipe.id);
      expect(saved.ingredients.map((item) => item.name)).toEqual(ingredients[index].map((item) => item.name));
      expect(saved.steps.map((item) => item.instruction)).toEqual(['Koka']);
    }
    expect((await request('PUT', '/api/weekly-plan', {
      weekStart: '2026-11-30',
      meals: recipes.map((recipe) => ({ recipeId: recipe.id, type: 'dinner' })),
    })).status).toBe(200);
    const list = await request('POST', '/api/weekly-plan/shopping-list', { weekStart: '2026-11-30' });
    expect(list.status).toBe(201);
    expect(list.body.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'Mjölk', amount: '1', unit: 'l' }),
      expect.objectContaining({ name: 'Morötter', amount: '2 st + 500 g', unit: '' }),
      expect.objectContaining({ name: 'Ägg', amount: '2', unit: 'st' }),
    ]));
  });
});
