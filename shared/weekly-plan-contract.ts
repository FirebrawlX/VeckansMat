export type MealType = 'dinner' | 'lunch';

export interface WeeklyPlanEntryInput {
  recipeId: string;
  type: MealType;
  eaten?: boolean;
}

export function isWeeklyPlanEntryInput(value: unknown): value is WeeklyPlanEntryInput {
  if (!value || typeof value !== 'object') return false;
  const entry = value as { recipeId?: unknown; type?: unknown; eaten?: unknown };
  return typeof entry.recipeId === 'string'
    && Boolean(entry.recipeId)
    && (entry.type === 'dinner' || entry.type === 'lunch')
    && (entry.eaten === undefined || typeof entry.eaten === 'boolean');
}
