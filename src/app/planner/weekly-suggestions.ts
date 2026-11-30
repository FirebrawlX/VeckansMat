import type { Recipe } from '../core/family.types';
import type { WeeklyPlanEntryInput } from '../../../shared/weekly-plan-contract';

type MealType = WeeklyPlanEntryInput['type'];
export type PlanEntry = WeeklyPlanEntryInput & { eaten: boolean };
export interface PlannerPreferences {
  dinners: number;
  lunch: number;
}

export function buildWeeklySuggestions(recipes: Recipe[], preferences: PlannerPreferences): PlanEntry[] {
  const picked: PlanEntry[] = [];
  const used = new Set<string>();
  const choose = (type: MealType): boolean => {
    const candidates = recipes.filter((recipe) => !used.has(recipe.id) && recipe.mealKind === type);
    if (!candidates.length) return false;
    const recipe = candidates[Math.floor(Math.random() * candidates.length)];
    used.add(recipe.id);
    picked.push({ recipeId: recipe.id, type, eaten: false });
    return true;
  };
  for (let i = 0; i < preferences.dinners && choose('dinner'); i++) {}
  for (let i = 0; i < preferences.lunch && choose('lunch'); i++) {}
  return picked;
}
