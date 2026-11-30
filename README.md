# VeckansMat

[Open VeckansMat](https://veckansmat.veckans-mat.workers.dev)

VeckansMat helps your family decide what to eat and keep track of what to buy. The app is in Swedish and works on phones, tablets, and computers.

Unlock the app with your family PIN. You can save favorite recipes, choose how many dinners and lunches to suggest for the week, and make a shopping list from the week's meals. Suggestions are chosen randomly from recipes of the corresponding meal kind. Mark items as you shop, add anything you need, and group ingredients in the order that suits your store. Give each ingredient a section letter, name the sections, and arrange them to match your usual route through the shop.

While editing a weekly suggestion, use “Välj” on a meal to replace it with a specific available recipe of the same kind. An accepted plan must first be unlocked with the family PIN.

Everyone using the shared PIN can see and change the family's recipes, meal plans, and lists. Keep the PIN within the family.

The app follows the device's light or dark appearance on first use. Choose a theme on the unlock screen to save a preference on that device.

## Development

- [Operations, releases, and backups](docs/operations.md)
- [Development and data-protection guidelines](docs/development-guidelines.md)

The Angular application lives in `src/`, the Cloudflare Worker in `server/`, and code shared by both in `shared/`. Database migrations are in `migrations/`; operational scripts are in `scripts/`.
