# Agent notes

Keep these requirements in view when changing VeckansMat.

## Product

- Private family app for weekly dinner planning, recipes, and shopping lists.
- The family-facing interface is Swedish; source code and project notes are English.
- Mobile first: readable text, large touch targets, accessible labels, and clear save/error feedback.
- Use `public/favicon.svg` for the app's plate-and-cutlery brand mark, including loading and unlock views. Regenerate the 16/32/48px `public/favicon.ico` fallback and bump icon URLs when changing it. Keep the unlock screen's theme picker in the upper-right corner with 44px touch targets.
- Keep weekly meal cards compact on mobile. Do not stretch each meal card to the full screen width; preserve a dense layout that limits scrolling on the family's Xperia 5 V.
- In planned meal cards, show the meal occasion (dinner or lunch) first, then the food category (meat, fish, vegetarian, vegan, or other), followed by preference traits such as favorite, quick, and child-friendly.
- Prefer simple flows and preserve existing family data.

## How it works

- Angular client and Cloudflare Worker API are deployed together; D1 stores recipes, plans, lists, and sessions.
- A shared family PIN unlocks the app. Validate it on the server; never expose it in client code, files committed to Git, logs, or command arguments. Local development uses a disposable PIN in ignored `.dev.vars`.
- The Worker protects recipe, plan, list, and store-section APIs with the session cookie.
- Shopping-list ingredients are combined by name. A category chosen for an ingredient is remembered by normalized ingredient name and reused in recipes and future lists. Section names and order are shared family settings in D1.
- Each weekly plan keeps its existing shopping list when the plan changes. The list is not automatically rebuilt; users must explicitly choose regeneration and are warned that their own list edits will be removed.
- Older weekly lists may contain multiple recipe-linked rows for the same normalized ingredient. Clients opting in with `X-Shopping-List-Groups: 1` group those rows for display without rewriting them; checking the group checks all its rows, while edits and deletion target an explicitly selected original row. Older clients receive the original rows. Manual rows are not assumed to be recipe-generated.
- Add numbered SQL migrations for schema changes. Apply them before deploying code that needs them.

## Existing ingredient matching

- Generated lists and section memory currently normalize names by lowercasing, removing accents and preparation words, and applying a small set of singular aliases. For example, `morötter` and `morot` match. Different Swedish words can also collide after accents are removed.
- Compatible numeric amounts are combined using unit conversions; incompatible amounts are retained as text, such as `2 st + 500 g`. Repeated identical unparsed amounts are deduplicated.
- Changing matching rules can change future list generation, checked-state restoration, and existing section-memory lookups. Do not silently rewrite saved records or memory keys when changing these rules; review ambiguous examples and test compatibility first.

## Change requirements

- Keep API validation on the server, including for data entered in the UI.
- Preserve checked shopping items when refreshing generated lists where practical.
- Do not deploy or apply remote migrations unless the user asks for deployment.
- Keep the README focused on family users; put operational commands in [operations.md](./operations.md).

## Database data protection

- NEVER overwrite, reset, reseed, truncate, or otherwise risk losing information already saved in the database. This applies to all AI agents and future AI-assisted changes.
- Preserve existing family data when changing schemas or database code. Prefer additive, backward-compatible migrations and explicit record-level updates.
- Before any database operation that could affect existing records, verify its scope and ensure a recoverable backup exists. Never run destructive database operations as a shortcut for development or deployment.
- Only change or delete a saved record when the user explicitly requests that specific change through the product or task.
