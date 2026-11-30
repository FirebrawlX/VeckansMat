import { cleanText, json, readBody } from './http.js';

export async function getPantryItems(db) {
  const { results } = await db.prepare('SELECT id, name, amount, unit, section_code AS sectionCode, position FROM pantry_items ORDER BY position, name').all();
  return results;
}

export async function listPantryItems(db) { return json(await getPantryItems(db)); }

function cleanPantryItem(body) {
  const name = cleanText(body?.name, 160);
  const amount = cleanText(body?.amount, 40);
  const unit = cleanText(body?.unit, 40);
  const sectionCode = cleanText(body?.sectionCode, 4).toUpperCase();
  if (!name) return { error: 'Enter an item name.' };
  if (sectionCode && !/^[A-Z]$/.test(sectionCode)) return { error: 'Choose a valid store section.' };
  return { name, amount, unit, sectionCode };
}

export async function addPantryItem(request, db) {
  const body = await readBody(request);
  const item = cleanPantryItem(body);
  if (item.error) return json({ error: item.error }, 400);
  if (item.sectionCode && !(await db.prepare('SELECT code FROM store_sections WHERE code = ?').bind(item.sectionCode).first())) {
    return json({ error: 'Choose an existing store section.' }, 400);
  }
  const id = crypto.randomUUID();
  const { maxPosition } = await db.prepare('SELECT COALESCE(MAX(position), -1) AS maxPosition FROM pantry_items').first();
  await db.prepare('INSERT INTO pantry_items (id, name, amount, unit, section_code, position) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(id, item.name, item.amount, item.unit, item.sectionCode, maxPosition + 1).run();
  return json({ id, ...item, position: maxPosition + 1 }, 201);
}

export async function updatePantryItem(request, db, id) {
  const current = await db.prepare('SELECT * FROM pantry_items WHERE id = ?').bind(id).first();
  if (!current) return json({ error: 'Pantry item not found.' }, 404);
  const body = await readBody(request);
  const item = cleanPantryItem({
    name: body.name === undefined ? current.name : body.name,
    amount: body.amount === undefined ? current.amount : body.amount,
    unit: body.unit === undefined ? current.unit : body.unit,
    sectionCode: body.sectionCode === undefined ? current.section_code : body.sectionCode,
  });
  if (item.error) return json({ error: item.error }, 400);
  if (item.sectionCode && !(await db.prepare('SELECT code FROM store_sections WHERE code = ?').bind(item.sectionCode).first())) {
    return json({ error: 'Choose an existing store section.' }, 400);
  }
  await db.prepare('UPDATE pantry_items SET name = ?, amount = ?, unit = ?, section_code = ? WHERE id = ?')
    .bind(item.name, item.amount, item.unit, item.sectionCode, id).run();
  return json({ id, ...item, position: current.position });
}
