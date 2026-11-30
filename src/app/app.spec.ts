import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { App, canCreateShoppingListForWeek, getShoppingWeekStart, isShoppingWeekClosed } from './app';
import { AuthService } from './core/auth.service';
import { getOfferMenuWeekStart } from './core/week-date';
import { Recipe, FamilyApiService, ShoppingList, WeeklyPlan } from './core/family-api.service';

describe('App', () => {
  it('uses the following Monday as the shopping week on Saturday and Sunday', () => {
    expect(getShoppingWeekStart(new Date(2026, 9, 31))).toBe('2026-11-02');
    expect(getShoppingWeekStart(new Date(2026, 10, 1))).toBe('2026-11-02');
  });

  it('keeps the current Monday-to-Sunday week on weekdays', () => {
    expect(getShoppingWeekStart(new Date(2026, 9, 30))).toBe('2026-10-26');
    expect(getShoppingWeekStart(new Date(2026, 10, 2))).toBe('2026-11-02');
  });

  it('targets the week after this week’s offers, including on Sunday', () => {
    expect(getOfferMenuWeekStart(new Date(2026, 10, 16))).toBe('2026-11-23');
    expect(getOfferMenuWeekStart(new Date(2026, 10, 22))).toBe('2026-11-23');
  });

  it('only allows list creation for the upcoming week on weekends', () => {
    const sunday = new Date(2026, 10, 1);
    expect(canCreateShoppingListForWeek(sunday, '2026-11-02')).toBe(true);
    expect(canCreateShoppingListForWeek(sunday, '2026-10-26')).toBe(false);
    expect(canCreateShoppingListForWeek(new Date(2026, 10, 2), '2026-10-26')).toBe(true);
  });

  it('locks the current week after its preceding shopping weekend', () => {
    expect(isShoppingWeekClosed(new Date(2026, 10, 2), '2026-10-26')).toBe(true);
    expect(isShoppingWeekClosed(new Date(2026, 10, 2), '2026-11-02')).toBe(true);
    expect(isShoppingWeekClosed(new Date(2026, 10, 1), '2026-10-19')).toBe(true);
    expect(isShoppingWeekClosed(new Date(2026, 10, 1), '2026-10-26')).toBe(true);
    expect(isShoppingWeekClosed(new Date(2026, 10, 1), '2026-11-02')).toBe(false);
  });

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
    })
      .compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('should render the Swedish unlock title', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('Välkommen hem.');
  });

  it('uses a known ingredient name and its store section in the recipe form', () => {
    const app = TestBed.createComponent(App).componentInstance;
    app.ingredientInventory = [{
      name: 'Gurka',
      sectionCode: 'A',
      recipeCount: 2,
      shoppingListCount: 1,
      pantryCount: 0,
      originalName: 'Gurka',
      originalSectionCode: 'A',
    }];
    app.recipeForm.ingredients[0].name = 'gurka';

    app.selectIngredientFromInventory(0);

    expect(app.recipeForm.ingredients[0]).toMatchObject({ name: 'Gurka', sectionCode: 'A' });
  });

  it('sorts the ingredient inventory by section and then by name', () => {
    const app = TestBed.createComponent(App).componentInstance;
    app.inventorySort = 'section';
    app.storeSections = [
      { code: 'A', name: 'Frukt & grönt', position: 0 },
      { code: 'B', name: 'Mejeri', position: 1 },
    ];
    app.ingredientInventory = [
      { name: 'Mjölk', sectionCode: 'B', recipeCount: 1, shoppingListCount: 0, pantryCount: 0, originalName: 'Mjölk', originalSectionCode: 'B' },
      { name: 'Äpple', sectionCode: 'A', recipeCount: 1, shoppingListCount: 0, pantryCount: 0, originalName: 'Äpple', originalSectionCode: 'A' },
      { name: 'Banan', sectionCode: 'A', recipeCount: 1, shoppingListCount: 0, pantryCount: 0, originalName: 'Banan', originalSectionCode: 'A' },
    ];

    expect(app.filteredIngredientInventory.map((item) => item.name)).toEqual(['Banan', 'Äpple', 'Mjölk']);
  });

  it('creates random dinner and lunch suggestions without category or metadata priorities', () => {
    const app = TestBed.createComponent(App).componentInstance;
    const recipe = (id: string, foodType: Recipe['foodType'], mealKind: Recipe['mealKind']): Recipe => ({
      id, title: id, foodType, mealKind, description: '', prepMinutes: null, cookMinutes: null,
      servings: null, difficulty: 'easy', favorite: true, kidFriendly: false, confirmed: false,
      ingredients: [], steps: [], createdAt: 0, updatedAt: 0,
    });
    app.recipes = [
      { ...recipe('other', 'other', 'dinner'), difficulty: 'hard', favorite: false },
      recipe('chicken', 'chicken', 'dinner'),
      recipe('meat', 'meat', 'dinner'),
      recipe('lunch', 'other', 'lunch'),
    ];
    app.preferences = { dinners: 2, lunch: 1 };
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      app.randomizeWeek();
      expect(app.planDraft).toEqual([
        { recipeId: 'other', type: 'dinner', eaten: false },
        { recipeId: 'chicken', type: 'dinner', eaten: false },
        { recipeId: 'lunch', type: 'lunch', eaten: false },
      ]);
      app.preferences = { dinners: 0, lunch: 5 };
      app.randomizeWeek();
      expect(app.planDraft).toEqual([{ recipeId: 'lunch', type: 'lunch', eaten: false }]);
      app.preferences = { dinners: 5, lunch: 0 };
      app.randomizeWeek();
      expect(app.planDraft.map((entry) => entry.recipeId)).toEqual(['other', 'chicken', 'meat']);
    } finally {
      random.mockRestore();
    }
  });

  it('shows only dinner and lunch controls in the preference builder', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    vi.spyOn(app, 'loadAppData').mockResolvedValue();
    app.auth.isLoading.set(false);
    app.auth.isUnlocked.set(true);
    app.recipes = [{
      id: 'recipe', title: 'Recept', foodType: 'meat', mealKind: 'dinner', description: '',
      prepMinutes: null, cookMinutes: null, servings: null, difficulty: 'easy', favorite: true,
      kidFriendly: true, confirmed: false, ingredients: [], steps: [], createdAt: 0, updatedAt: 0,
    }];
    fixture.detectChanges();

    const builder = (fixture.nativeElement as HTMLElement).querySelector('.preference-builder');
    expect(builder?.querySelectorAll('button').length).toBe(5);
    expect(Array.from(builder?.querySelectorAll('button[aria-label]') ?? []).map((button) => button.getAttribute('aria-label')))
      .toEqual(['Färre middagar', 'Fler middagar', 'Färre luncher', 'Fler luncher']);
    expect(builder?.textContent).not.toMatch(/Kött|Kyckling|Fisk|Vego|Enkelt|Barnvänligt|Favoriter/);
  });

  it('shows only cooking time and preserves existing preparation data when editing', async () => {
    const recipe: Recipe = {
      id: 'recipe', title: 'Soppa', foodType: 'other', mealKind: 'dinner', description: '',
      prepMinutes: 15, cookMinutes: 30, servings: 2, difficulty: 'easy', favorite: false,
      kidFriendly: false, confirmed: false, ingredients: [{ name: 'Vatten', amount: '', unit: '' }],
      steps: [{ id: 'step', instruction: 'Koka', position: 0 }], createdAt: 0, updatedAt: 0,
    };
    const updateRecipe = vi.fn().mockResolvedValue(recipe);
    TestBed.overrideProvider(FamilyApiService, { useValue: { updateRecipe } });
    TestBed.overrideProvider(AuthService, { useValue: { isLoading: signal(false), isUnlocked: signal(true) } });
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    vi.spyOn(app, 'loadAppData').mockResolvedValue();
    vi.spyOn(app, 'loadIngredientInventory').mockResolvedValue();
    app.recipes = [recipe, { ...recipe, id: 'prep-only', title: 'Sallad', cookMinutes: null }];
    app.screen = 'collection';
    fixture.detectChanges();

    const cards = (fixture.nativeElement as HTMLElement).querySelectorAll('.recipe-card');
    expect(cards[0].querySelector('.recipe-time')?.textContent).toContain('30 min');
    expect(cards[1].querySelector('.recipe-time')).toBeNull();
    fixture.destroy();
    const editFixture = TestBed.createComponent(App);
    const editApp = editFixture.componentInstance;
    vi.spyOn(editApp, 'loadAppData').mockResolvedValue();
    vi.spyOn(editApp, 'loadIngredientInventory').mockResolvedValue();
    editApp.editRecipe(recipe);
    editFixture.detectChanges();
    await editFixture.whenStable();
    expect((editFixture.nativeElement as HTMLElement).querySelector('#prep-time')).toBeNull();
    expect((editFixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#cook-time')?.value).toBe('30');
    editApp.recipeForm.cookMinutes = 45;
    await editApp.saveRecipe();
    expect(updateRecipe).toHaveBeenCalledWith('recipe', expect.objectContaining({ prepMinutes: 15, cookMinutes: 45 }));
  });

  it('lets an editable meal be replaced with an available recipe of the same kind', async () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    vi.spyOn(app, 'loadAppData').mockResolvedValue();
    app.auth.isLoading.set(false);
    app.auth.isUnlocked.set(true);
    const recipe = (id: string, mealKind: Recipe['mealKind']): Recipe => ({
      id, title: id, foodType: 'other', mealKind, description: '', prepMinutes: null, cookMinutes: null,
      servings: null, difficulty: 'easy', favorite: false, kidFriendly: false, confirmed: false,
      ingredients: [], steps: [], createdAt: 0, updatedAt: 0,
    });
    app.recipes = [recipe('Soppa', 'dinner'), recipe('Pasta', 'dinner'), recipe('Tacos', 'dinner'), recipe('Lunch', 'lunch'), recipe('Sallad', 'lunch')];
    app.planDraft = [{ recipeId: 'Soppa', type: 'dinner', eaten: true }, { recipeId: 'Pasta', type: 'dinner', eaten: false }, { recipeId: 'Lunch', type: 'lunch', eaten: false }];
    app.savedRecipeIds = app.planDraft.map((entry) => ({ ...entry }));
    fixture.detectChanges();

    const select = (fixture.nativeElement as HTMLElement).querySelector<HTMLSelectElement>('select[aria-label="Välj recept istället för Soppa"]')!;
    expect(Array.from(select.options).map((option) => option.value)).toEqual(['', 'Tacos']);
    expect(app.replacementRecipes(2).map((item) => item.id)).toEqual(['Sallad']);
    app.selectPlanRecipe(0, 'Pasta');
    app.selectPlanRecipe(0, 'Sallad');
    expect(app.planDraft[0].recipeId).toBe('Soppa');
    select.value = 'Tacos';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(app.planDraft[0]).toEqual({ recipeId: 'Tacos', type: 'dinner', eaten: false });
    expect(app.isPlanDirty).toBe(true);

    app.planAccepted = true;
    app.selectPlanRecipe(2, 'Sallad');
    expect(app.planDraft[2].recipeId).toBe('Lunch');
    app.planAccepted = false;
    app.planSaving = true;
    app.selectPlanRecipe(2, 'Sallad');
    expect(app.planDraft[2].recipeId).toBe('Lunch');
    app.planSaving = false;
    await app.cancelPlanEditing();
    expect(app.planDraft).toEqual(app.savedRecipeIds);
    expect(app.isPlanDirty).toBe(false);
  });

  it('keeps the selected week and draft stable while saving a plan', async () => {
    let finish!: (plan: WeeklyPlan) => void;
    TestBed.overrideProvider(FamilyApiService, {
      useValue: { saveWeeklyPlan: () => new Promise<WeeklyPlan>((resolve) => { finish = resolve; }) },
    });
    const app = TestBed.createComponent(App).componentInstance;
    app.weekStart = '2026-11-30';
    app.planDraft = [{ recipeId: 'recipe-1', type: 'dinner', eaten: false }];

    const saving = app.savePlan();
    app.shiftWeek(1);
    app.removePlanEntry(0);
    await app.cancelPlanEditing();
    expect(app.weekStart).toBe('2026-11-30');
    expect(app.planDraft).toHaveLength(1);

    finish({ weekStart: '2026-11-30', updatedAt: 1, shoppingListId: null, meals: [] });
    await saving;
    expect(app.savedRecipeIds).toEqual([{ recipeId: 'recipe-1', type: 'dinner', eaten: false }]);
  });

  it('keeps the existing shopping list after saving a changed plan', async () => {
    const list: ShoppingList = { id: 'list-1', title: 'Lista', createdAt: 1, updatedAt: 1, items: [] };
    const plan: WeeklyPlan = {
      weekStart: '2026-11-30', updatedAt: 2, shoppingListId: list.id,
      meals: [{ day: 0, recipeId: 'recipe-1', recipeTitle: 'Soppa', type: 'dinner', eaten: false }],
    };
    TestBed.overrideProvider(FamilyApiService, {
      useValue: { saveWeeklyPlan: async () => plan },
    });
    const app = TestBed.createComponent(App).componentInstance;
    app.weekStart = plan.weekStart;
    app.planDraft = [{ recipeId: 'recipe-1', type: 'dinner', eaten: false }];
    app.shoppingList = list;

    app.removePlanEntry(0);
    expect(app.shoppingList).toEqual(list);
    app.planDraft = [{ recipeId: 'recipe-1', type: 'dinner', eaten: false }];
    await app.savePlan();

    expect(app.shoppingList).toEqual(list);
    expect(app.planMessage).toContain('oförändrad');
    expect(app.weekError).toBe('');
  });

  it('asks the user to reload if another device linked a list during the plan save', async () => {
    const plan: WeeklyPlan = {
      weekStart: '2026-11-30', updatedAt: 2, shoppingListId: 'list-1',
      meals: [{ day: 0, recipeId: 'recipe-1', recipeTitle: 'Soppa', type: 'dinner', eaten: false }],
    };
    TestBed.overrideProvider(FamilyApiService, {
      useValue: { saveWeeklyPlan: async () => plan },
    });
    const app = TestBed.createComponent(App).componentInstance;
    app.weekStart = plan.weekStart;
    app.planDraft = [{ recipeId: 'recipe-1', type: 'dinner', eaten: false }];

    await app.savePlan();

    expect(app.planAccepted).toBe(true);
    expect(app.weeklyPlan).toEqual(plan);
    expect(app.weekError).toContain('Planen är sparad');
  });

  it('updates the stored meal position even if earlier meals are missing', async () => {
    const calls: number[] = [];
    TestBed.overrideProvider(FamilyApiService, {
      useValue: { setWeeklyMealEaten: async (_week: string, position: number) => { calls.push(position); } },
    });
    const app = TestBed.createComponent(App).componentInstance;
    app.weekStart = '2026-11-30';
    app.weeklyPlan = {
      weekStart: app.weekStart, updatedAt: 1, shoppingListId: null,
      meals: [{ day: 3, recipeId: 'recipe-1', recipeTitle: 'Soppa', type: 'dinner', eaten: false }],
    };
    app.planDraft = [{ recipeId: 'recipe-1', type: 'dinner', eaten: false }];
    app.savedRecipeIds = app.planDraft.map((entry) => ({ ...entry }));
    app.planAccepted = true;

    await app.toggleMealEaten(0);

    expect(calls).toEqual([3]);
    expect(app.planDraft[0].eaten).toBe(true);
  });

  it('does not replace a newly selected list when an older refresh completes', async () => {
    let finish!: (list: ShoppingList) => void;
    TestBed.overrideProvider(FamilyApiService, {
      useValue: { getShoppingList: () => new Promise<ShoppingList>((resolve) => { finish = resolve; }) },
    });
    const app = TestBed.createComponent(App).componentInstance;
    const oldList = { id: 'old', title: 'Old', createdAt: 0, updatedAt: 0, items: [] };
    const newList = { id: 'new', title: 'New', createdAt: 0, updatedAt: 0, items: [] };
    app.shoppingList = oldList;
    const refreshing = app.refreshShoppingListData();
    app.shoppingList = newList;
    finish(oldList);
    await refreshing;

    expect(app.shoppingList).toEqual(newList);
  });

  it('does not send conflicting checks for an item while its update is pending', async () => {
    let finish!: () => void;
    const updateShoppingItem = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    TestBed.overrideProvider(FamilyApiService, { useValue: { updateShoppingItem } });
    const app = TestBed.createComponent(App).componentInstance;
    const item = { id: 'item', name: 'Mjölk', amount: '', unit: '', checked: false, isOffer: false, recipeId: null, position: 0, sectionCode: '' };
    app.shoppingList = { id: 'list', title: 'Lista', createdAt: 0, updatedAt: 0, items: [item] };

    const first = app.toggleShoppingItem(item);
    await app.toggleShoppingItem(app.shoppingList.items[0]);
    expect(updateShoppingItem).toHaveBeenCalledTimes(1);
    expect(app.togglingShoppingItemIds.has(item.id)).toBe(true);
    finish();
    await first;
    expect(app.togglingShoppingItemIds.has(item.id)).toBe(false);
    expect(app.shoppingList.items[0].checked).toBe(true);
  });

  it('does not modify another list when a pending check fails', async () => {
    let fail!: (error: Error) => void;
    TestBed.overrideProvider(FamilyApiService, {
      useValue: { updateShoppingItem: () => new Promise<void>((_resolve, reject) => { fail = reject; }) },
    });
    const app = TestBed.createComponent(App).componentInstance;
    const item = { id: 'item', name: 'Mjölk', amount: '', unit: '', checked: false, isOffer: false, recipeId: null, position: 0, sectionCode: '' };
    app.shoppingList = { id: 'old', title: 'Old', createdAt: 0, updatedAt: 0, items: [item] };

    const pending = app.toggleShoppingItem(item);
    const newList = { id: 'new', title: 'New', createdAt: 0, updatedAt: 0, items: [] };
    app.shoppingList = newList;
    fail(new Error('Network failed'));
    await pending;

    expect(app.shoppingList).toEqual(newList);
    expect(app.togglingShoppingItemIds.size).toBe(0);
  });

  it('checks every original row of a grouped item and requires a refresh after an uncertain result', async () => {
    const checkShoppingItemGroup = vi.fn().mockResolvedValueOnce({ checked: true }).mockRejectedValueOnce(new Error('Offline'));
    TestBed.overrideProvider(FamilyApiService, { useValue: { checkShoppingItemGroup } });
    const app = TestBed.createComponent(App).componentInstance;
    const source = { id: 's1', name: 'Morot', amount: '1', unit: 'st', checked: false, isOffer: false, recipeId: 'r1', position: 0, sectionCode: '' };
    const item = { ...source, sourceItems: [source, { ...source, id: 's2', recipeId: 'r2' }] };
    app.shoppingList = { id: 'list', title: 'Lista', createdAt: 0, updatedAt: 0, items: [item] };

    await app.toggleShoppingItem(item);
    expect(checkShoppingItemGroup).toHaveBeenCalledWith('list', ['s1', 's2'], true);
    expect(app.shoppingList.items[0].sourceItems?.every((row) => row.checked)).toBe(true);

    await app.toggleShoppingItem(app.shoppingList.items[0]);
    expect(app.shoppingList.items[0].checked).toBe(true);
    expect(app.groupedListNeedsRefresh).toBe(true);
    await app.toggleShoppingItem(app.shoppingList.items[0]);
    expect(checkShoppingItemGroup).toHaveBeenCalledTimes(2);
  });

  it('reports a saved individual row separately from a failed list refresh', async () => {
    const updateShoppingItem = vi.fn().mockResolvedValue({});
    const getShoppingList = vi.fn().mockRejectedValue(new Error('Offline'));
    TestBed.overrideProvider(FamilyApiService, { useValue: { updateShoppingItem, getShoppingList } });
    const app = TestBed.createComponent(App).componentInstance;
    const source = { id: 's1', name: 'Morot', amount: '1', unit: 'st', checked: false, isOffer: false, recipeId: 'r1', position: 0, sectionCode: '' };
    app.shoppingList = { id: 'list', title: 'Lista', createdAt: 0, updatedAt: 0, items: [
      { ...source, sourceItems: [source, { ...source, id: 's2' }] },
    ] };
    app.editShoppingItem(source);
    app.editingShoppingItemDraft.amount = '3';

    await app.saveShoppingItem(source, true);

    expect(updateShoppingItem).toHaveBeenCalledWith('s1', { name: 'Morot', amount: '3', unit: 'st' });
    expect(app.groupedListNeedsRefresh).toBe(true);
    expect(app.shoppingItemError).toContain('Ändringen sparades');
  });

  it('requires a refresh when deleting a grouped row has an uncertain outcome', async () => {
    TestBed.overrideProvider(FamilyApiService, { useValue: { deleteShoppingItem: vi.fn().mockRejectedValue(new Error('Offline')) } });
    const app = TestBed.createComponent(App).componentInstance;
    const source = { id: 's1', name: 'Morot', amount: '1', unit: 'st', checked: false, isOffer: false, recipeId: 'r1', position: 0, sectionCode: '' };
    app.shoppingList = { id: 'list', title: 'Lista', createdAt: 0, updatedAt: 0, items: [
      { ...source, sourceItems: [source, { ...source, id: 's2' }] },
    ] };
    app.expandedShoppingItemId = 's1';

    await app.deleteShoppingItem(source, true);

    expect(app.groupedListNeedsRefresh).toBe(true);
    expect(app.expandedShoppingItemId).toBeNull();
    expect(app.shoppingItemError).toContain('kunde inte bekräftas');
  });

  it('does not add an item to another list when a pending add completes', async () => {
    let finish!: (item: ShoppingList['items'][number]) => void;
    TestBed.overrideProvider(FamilyApiService, {
      useValue: { addShoppingItem: () => new Promise<ShoppingList['items'][number]>((resolve) => { finish = resolve; }) },
    });
    const app = TestBed.createComponent(App).componentInstance;
    const item = { id: 'item', name: 'Mjölk', amount: '', unit: '', checked: false, isOffer: false, recipeId: null, position: 0, sectionCode: '' };
    app.shoppingList = { id: 'old', title: 'Old', createdAt: 0, updatedAt: 0, items: [] };
    app.shoppingItemDraft.name = 'Mjölk';
    const pending = app.addShoppingItem();
    const newList = { id: 'new', title: 'New', createdAt: 0, updatedAt: 0, items: [] };
    app.shoppingList = newList;
    finish(item);
    await pending;

    expect(app.shoppingList).toEqual(newList);
    expect(app.shoppingItemMessage).not.toBe('Tillagd i listan.');
  });

  it('does not apply an item edit to a newly selected list', async () => {
    let finish!: (item: ShoppingList['items'][number]) => void;
    TestBed.overrideProvider(FamilyApiService, {
      useValue: { updateShoppingItem: () => new Promise<ShoppingList['items'][number]>((resolve) => { finish = resolve; }) },
    });
    const app = TestBed.createComponent(App).componentInstance;
    const item = { id: 'item', name: 'Mjölk', amount: '', unit: '', checked: false, isOffer: false, recipeId: null, position: 0, sectionCode: '' };
    app.shoppingList = { id: 'old', title: 'Old', createdAt: 0, updatedAt: 0, items: [item] };
    app.editShoppingItem(item);
    const pending = app.saveShoppingItem(item);
    const newList = { id: 'new', title: 'New', createdAt: 0, updatedAt: 0, items: [] };
    app.shoppingList = newList;
    finish({ ...item, amount: '2' });
    await pending;

    expect(app.shoppingList).toEqual(newList);
    expect(app.shoppingItemMessage).not.toBe('Ändringen är sparad.');
  });

  it('restores only the failed deletion without undoing other list changes', async () => {
    let fail!: (error: Error) => void;
    TestBed.overrideProvider(FamilyApiService, {
      useValue: { deleteShoppingItem: () => new Promise<void>((_resolve, reject) => { fail = reject; }) },
    });
    const app = TestBed.createComponent(App).componentInstance;
    const item = { id: 's1', name: 'Morot', amount: '1', unit: 'st', checked: false, isOffer: false, recipeId: null, position: 0, sectionCode: '' };
    const other = { ...item, id: 's2', name: 'Mjölk', position: 1 };
    app.shoppingList = { id: 'list', title: 'Lista', createdAt: 0, updatedAt: 0, items: [item, other] };
    const pending = app.deleteShoppingItem(item);
    app.shoppingList = { ...app.shoppingList, items: [{ ...other, checked: true }] };
    fail(new Error('Offline'));
    await pending;

    expect(app.shoppingList.items).toEqual([item, { ...other, checked: true }]);
  });
});
