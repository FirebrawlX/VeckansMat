import { isWeeklyPlanEntryInput } from '../../../shared/weekly-plan-contract';

describe('weekly-plan entry contract', () => {
  it('accepts lunch and dinner entries with an optional eaten state', () => {
    expect(isWeeklyPlanEntryInput({ recipeId: 'recipe-1', type: 'dinner' })).toBe(true);
    expect(isWeeklyPlanEntryInput({ recipeId: 'recipe-2', type: 'lunch', eaten: false })).toBe(true);
  });

  it.each([
    null,
    { recipeId: '', type: 'dinner' },
    { recipeId: 7, type: 'dinner' },
    { recipeId: 'recipe-1', type: 'breakfast' },
    { recipeId: 'recipe-1', type: 'dinner', eaten: 'yes' },
  ])('rejects invalid entry %#', (value) => {
    expect(isWeeklyPlanEntryInput(value)).toBe(false);
  });
});
