import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { IngredientInventoryItem, Recipe, RecipeDraft, ShoppingList, ShoppingListItem, StoreSection, WeeklyPlan } from './family.types';
import type { WeeklyPlanEntryInput } from '../../../shared/weekly-plan-contract';

export type {
  IngredientInventoryItem, Recipe, RecipeDraft, RecipeIngredient, RecipeStep,
  ShoppingList, ShoppingListItem, StoreSection, WeeklyMeal, WeeklyPlan,
} from './family.types';

@Injectable({ providedIn: 'root' })
export class FamilyApiService {
  private readonly http = inject(HttpClient);

  getRecipes(): Promise<Recipe[]> {
    return firstValueFrom(this.http.get<Recipe[]>('/api/recipes', { withCredentials: true }));
  }

  getStoreSections(): Promise<StoreSection[]> {
    return firstValueFrom(this.http.get<StoreSection[]>('/api/store-sections', { withCredentials: true }));
  }

  getIngredientInventory(): Promise<IngredientInventoryItem[]> {
    return firstValueFrom(this.http.get<IngredientInventoryItem[]>('/api/ingredient-inventory', { withCredentials: true }));
  }

  updateIngredientInventory(currentName: string, item: Pick<IngredientInventoryItem, 'name' | 'sectionCode'>): Promise<IngredientInventoryItem> {
    return firstValueFrom(this.http.patch<IngredientInventoryItem>('/api/ingredient-inventory', { currentName, ...item }, { withCredentials: true }));
  }

  saveStoreSections(sections: StoreSection[]): Promise<StoreSection[]> {
    return firstValueFrom(this.http.put<StoreSection[]>('/api/store-sections', { sections }, { withCredentials: true }));
  }

  getRecipe(id: string): Promise<Recipe> {
    return firstValueFrom(this.http.get<Recipe>(`/api/recipes/${encodeURIComponent(id)}`, { withCredentials: true }));
  }

  getWeeklyPlan(weekStart: string): Promise<WeeklyPlan> {
    return firstValueFrom(this.http.get<WeeklyPlan>(`/api/weekly-plan?weekStart=${encodeURIComponent(weekStart)}`, { withCredentials: true }));
  }

  saveWeeklyPlan(weekStart: string, meals: WeeklyPlanEntryInput[], pin?: string): Promise<WeeklyPlan> {
    return firstValueFrom(this.http.put<WeeklyPlan>('/api/weekly-plan', { weekStart, meals, pin }, { withCredentials: true }));
  }

  unlockWeeklyPlan(pin: string): Promise<{ unlocked: true }> {
    return firstValueFrom(this.http.post<{ unlocked: true }>('/api/weekly-plan/unlock', { pin }, { withCredentials: true }));
  }

  setWeeklyMealEaten(weekStart: string, position: number, eaten: boolean): Promise<WeeklyPlan> {
    return firstValueFrom(this.http.patch<WeeklyPlan>('/api/weekly-plan/meal', { weekStart, position, eaten }, { withCredentials: true }));
  }

  createWeeklyShoppingList(weekStart: string, regenerate = false): Promise<ShoppingList> {
    return firstValueFrom(this.http.post<ShoppingList>('/api/weekly-plan/shopping-list', { weekStart, regenerate }, {
      withCredentials: true, headers: { 'X-Shopping-List-Groups': '1' },
    }));
  }

  getShoppingList(id: string): Promise<ShoppingList> {
    return firstValueFrom(this.http.get<ShoppingList>(`/api/shopping-lists/${encodeURIComponent(id)}`, {
      withCredentials: true, headers: { 'X-Shopping-List-Groups': '1' },
    }));
  }

  createRecipe(recipe: RecipeDraft): Promise<Recipe> {
    return firstValueFrom(this.http.post<Recipe>('/api/recipes', recipe, { withCredentials: true }));
  }

  updateRecipe(id: string, recipe: RecipeDraft): Promise<Recipe> {
    return firstValueFrom(this.http.put<Recipe>(`/api/recipes/${encodeURIComponent(id)}`, recipe, { withCredentials: true }));
  }

  setRecipeConfirmation(id: string, confirmed: boolean, pin?: string): Promise<Recipe> {
    return firstValueFrom(this.http.patch<Recipe>(`/api/recipes/${encodeURIComponent(id)}/confirmation`, { confirmed, pin }, { withCredentials: true }));
  }

  deleteRecipe(id: string, pin: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/recipes/${encodeURIComponent(id)}`, { body: { pin }, withCredentials: true }));
  }

  getShoppingLists(): Promise<ShoppingList[]> {
    return firstValueFrom(this.http.get<ShoppingList[]>('/api/shopping-lists', { withCredentials: true }));
  }

  createShoppingList(title: string): Promise<ShoppingList> {
    return firstValueFrom(this.http.post<ShoppingList>('/api/shopping-lists', { title }, { withCredentials: true }));
  }

  renameShoppingList(id: string, title: string): Promise<{ id: string; title: string }> {
    return firstValueFrom(this.http.patch<{ id: string; title: string }>(`/api/shopping-lists/${encodeURIComponent(id)}`, { title }, { withCredentials: true }));
  }

  deleteShoppingList(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/shopping-lists/${encodeURIComponent(id)}`, { withCredentials: true }));
  }

  addShoppingItem(listId: string, item: Pick<ShoppingListItem, 'name' | 'amount' | 'unit'> & { isOffer?: boolean }): Promise<ShoppingListItem> {
    return firstValueFrom(this.http.post<ShoppingListItem>(`/api/shopping-lists/${encodeURIComponent(listId)}/items`, item, { withCredentials: true }));
  }

  addRecipesToShoppingList(listId: string, recipeIds: string[]): Promise<{ added: number }> {
    return firstValueFrom(this.http.post<{ added: number }>(`/api/shopping-lists/${encodeURIComponent(listId)}/from-recipes`, { recipeIds }, { withCredentials: true }));
  }

  updateShoppingItem(id: string, changes: Partial<Pick<ShoppingListItem, 'name' | 'amount' | 'unit' | 'checked' | 'sectionCode'>>): Promise<ShoppingListItem> {
    return firstValueFrom(this.http.patch<ShoppingListItem>(`/api/shopping-list-items/${encodeURIComponent(id)}`, changes, { withCredentials: true }));
  }

  checkShoppingItemGroup(listId: string, itemIds: string[], checked: boolean): Promise<{ checked: boolean }> {
    return firstValueFrom(this.http.patch<{ checked: boolean }>(
      `/api/shopping-lists/${encodeURIComponent(listId)}/items/check-group`, { itemIds, checked }, { withCredentials: true },
    ));
  }

  deleteShoppingItem(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`/api/shopping-list-items/${encodeURIComponent(id)}`, { withCredentials: true }));
  }
}
