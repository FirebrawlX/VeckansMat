export interface RecipeIngredient {
  id?: string;
  name: string;
  amount: string;
  unit: string;
  sectionCode?: string;
  position?: number;
}

export interface RecipeDraft {
  title: string;
  mealKind: 'dinner' | 'lunch';
  description: string;
  prepMinutes: number | null;
  cookMinutes: number | null;
  servings: number | null;
  foodType: 'meat' | 'chicken' | 'fish' | 'vegetarian' | 'vegan' | 'other';
  difficulty: 'easy' | 'medium' | 'hard';
  favorite: boolean;
  kidFriendly: boolean;
  ingredients: RecipeIngredient[];
  steps: string[];
}

export interface Recipe extends Omit<RecipeDraft, 'steps'> {
  id: string;
  confirmed: boolean;
  ingredients: RecipeIngredient[];
  steps: RecipeStep[];
  createdAt: number;
  updatedAt: number;
}

export interface RecipeStep {
  id: string;
  instruction: string;
  position: number;
}

export interface ShoppingListItem {
  id: string;
  name: string;
  amount: string;
  unit: string;
  checked: boolean;
  isOffer: boolean;
  recipeId: string | null;
  recipeTitles?: string[];
  sourceItems?: ShoppingListItem[];
  position: number;
  sectionCode: string;
}

export interface StoreSection { code: string; name: string; position: number; }
export interface IngredientInventoryItem {
  name: string;
  sectionCode: string;
  recipeCount: number;
  shoppingListCount: number;
  pantryCount: number;
}

export interface ShoppingList {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  items: ShoppingListItem[];
  sections?: StoreSection[];
}

export interface WeeklyMeal {
  day: number;
  recipeId: string | null;
  recipeTitle: string | null;
  type: 'dinner' | 'lunch';
  eaten: boolean;
}

export interface WeeklyPlan {
  weekStart: string;
  updatedAt: number | null;
  shoppingListId: string | null;
  meals: WeeklyMeal[];
}
