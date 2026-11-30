import type { Recipe } from '../core/family.types';
import type { WeeklyPlanEntryInput } from '../../../shared/weekly-plan-contract';

type MealType = WeeklyPlanEntryInput['type'];
export type PlanEntry = WeeklyPlanEntryInput & { eaten: boolean };
export interface PlannerPreferences {
  dinners: number;
  chicken: number;
  meat: number;
  fish: number;
  vegetarian: number;
  easy: number;
  kidFriendly: number;
  favorites: number;
  lunch: number;
}

export function buildWeeklySuggestions(recipes: Recipe[], preferences: PlannerPreferences): PlanEntry[] {
  const picked: PlanEntry[] = [];
  const used = new Set<string>();
  const choose = (predicate: (recipe: Recipe) => boolean, type: MealType, score: (recipe: Recipe) => number = () => 0): boolean => {
    const candidates = recipes.filter((recipe) => !used.has(recipe.id) && predicate(recipe));
    if (!candidates.length) return false;
    const topScore = Math.max(...candidates.map(score));
    const bestCandidates = candidates.filter((recipe) => score(recipe) === topScore);
    const recipe = bestCandidates[Math.floor(Math.random() * bestCandidates.length)];
    used.add(recipe.id);
    picked.push({ recipeId: recipe.id, type, eaten: false });
    return true;
  };
  const categoryNeeds: [Recipe['foodType'][], number][] = [
    [['chicken'], preferences.chicken], [['meat'], preferences.meat], [['fish'], preferences.fish], [['vegetarian', 'vegan'], preferences.vegetarian],
  ];
  const recipeFor = (entry: PlanEntry) => recipes.find((recipe) => recipe.id === entry.recipeId);
  const dinnersAlready = () => picked.filter((entry) => entry.type === 'dinner').length;
  const easyAlready = () => picked.filter((entry) => entry.type === 'dinner' && recipeFor(entry)?.difficulty === 'easy').length;
  const kidAlready = () => picked.filter((entry) => entry.type === 'dinner' && recipeFor(entry)?.kidFriendly).length;
  const favoriteAlready = () => picked.filter((entry) => recipeFor(entry)?.favorite).length;
  const metadataScore = (recipe: Recipe) => Number(recipe.difficulty === 'easy' && easyAlready() < preferences.easy) + Number(recipe.kidFriendly && kidAlready() < preferences.kidFriendly) + Number(recipe.favorite && favoriteAlready() < preferences.favorites);
  for (const [types, count] of categoryNeeds) for (let i = 0; i < count && dinnersAlready() < preferences.dinners; i++) choose((recipe) => recipe.mealKind === 'dinner' && types.includes(recipe.foodType), 'dinner', metadataScore);
  while (dinnersAlready() < preferences.dinners && choose((recipe) => recipe.mealKind === 'dinner', 'dinner', metadataScore)) {}
  for (let i = 0; i < preferences.lunch; i++) choose((recipe) => recipe.mealKind === 'lunch', 'lunch');
  while (easyAlready() < preferences.easy && dinnersAlready() < preferences.dinners && choose((recipe) => recipe.mealKind === 'dinner' && recipe.difficulty === 'easy', 'dinner', metadataScore)) {}
  while (kidAlready() < preferences.kidFriendly && dinnersAlready() < preferences.dinners && choose((recipe) => recipe.mealKind === 'dinner' && recipe.kidFriendly, 'dinner', metadataScore)) {}
  return picked;
}
