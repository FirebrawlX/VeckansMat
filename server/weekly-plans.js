import { cleanText, json, readBody } from './http.js';

export function isWeekStart(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value && date.getUTCDay() === 1;
}

export async function getWeeklyPlan(db, weekStart) {
  const { results } = await db.prepare(`SELECT m.position, m.recipe_id, m.meal_type, m.eaten, r.title AS recipe_title
    FROM weekly_plan_meals m LEFT JOIN recipes r ON r.id = m.recipe_id
    WHERE m.week_start = ? ORDER BY m.position`).bind(weekStart).all();
  const saved = await db.prepare('SELECT updated_at, shopping_list_id FROM weekly_plans WHERE week_start = ?')
    .bind(weekStart).first();
  return json({
    weekStart,
    updatedAt: saved?.updated_at ?? null,
    shoppingListId: saved?.shopping_list_id ?? null,
    meals: results.filter((meal) => meal.recipe_title).map((meal) => ({ day: meal.position, recipeId: meal.recipe_id, recipeTitle: meal.recipe_title, type: meal.meal_type, eaten: Boolean(meal.eaten) })),
  });
}

export async function updateWeeklyMeal(request, db) {
  const body = await readBody(request);
  const weekStart = cleanText(body.weekStart, 10);
  if (!isWeekStart(weekStart) || !Number.isInteger(body.position) || body.position < 0 || body.position > 20 || typeof body.eaten !== 'boolean') {
    return json({ error: 'Choose a valid planned meal and eaten state.' }, 400);
  }
  const meal = await db.prepare('SELECT position FROM weekly_plan_meals WHERE week_start = ? AND position = ?').bind(weekStart, body.position).first();
  if (!meal) return json({ error: 'Planned meal not found.' }, 404);
  await db.prepare('UPDATE weekly_plan_meals SET eaten = ? WHERE week_start = ? AND position = ?')
    .bind(Number(body.eaten), weekStart, body.position).run();
  return getWeeklyPlan(db, weekStart);
}
