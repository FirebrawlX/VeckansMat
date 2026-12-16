# Cloudflare operations

Keep this file to the few commands needed to run or deploy the app. Never record the production PIN or database exports in this repository.

## Local development

1. Copy `.dev.vars.example` to `.dev.vars` and set a disposable local PIN.
2. Run `npm run db:local`.
3. Start `npm run api` and `npm start` in separate terminals; open `http://localhost:4200/`.

## Dependency maintenance

Use `npm audit` to review all dependencies and `npm audit --omit=dev` to distinguish production dependencies from development tooling. Check dependency paths and available compatible fixes before upgrading; do not use `npm audit fix --force` as an unattended release step.

On npm versions that support install-script approvals, inspect new scripts with `npm install-scripts ls` before approving them. The pinned `workerd` approval runs Cloudflare's binary setup and version check; if the version changes, review the new script before approving it.

## Deploy

Do not deploy or apply remote migrations without explicit approval.

Before any release:

1. Run `npm run typecheck:domain`, `npm test -- --watch=false`, `npm run test:server`, `npm run build`, and `npm run test:mobile` (with Playwright Chromium installed). The mobile check mocks every API response and never contacts production.
2. Verify the actual production migration status without applying migrations using `npx wrangler d1 migrations list veckansmat --remote`; do not rely solely on the historical note below.
3. Assess the data risk of the release. For substantial changes to database handling, data migrations, or other changes that could put existing data at risk, confirm an off-repository backup exists and that the restore procedure has been tested on a separate, disposable database. Do not restore or replay tests against production.
4. Review every pending migration for data preservation and compatibility with both the current and new Worker. Apply a migration only after approval and backup verification.
5. Record the current deployed Worker version and plan a rollback. A code rollback is safe only when that version is compatible with the database schema; rolling back code does not undo data writes or migrations.
6. After an approved deployment, check authentication and read-only views first. Stop and investigate errors rather than resetting or reseeding data.

Use a feature branch and a pull request targeting the repository's `main` branch. Review the diff and require the validation workflow to pass before merging. Verify whether Cloudflare is configured to deploy on merge; if it is, treat merging as a production deployment.

For critical migrations or other high-risk data changes, test the candidate release with synthetic data in a separate Cloudflare Worker and D1 database. Verify the staging bindings before use: this repository's default `DB` binding points at production. Never use the production database for staging or test writes.

For changes affecting shopping-list persistence, also exercise an older weekly list containing repeated recipe-linked ingredients and manual items on staging: opening it must leave the saved rows unchanged; group checks must update all corresponding rows; editing or deleting must affect only the selected original row. Verify simultaneous creation from two clients produces one linked list. Test explicit regeneration separately, since it replaces list items and can remove manual changes and offer markers.

Older cached clients receive the original individual rows until refreshed. The previous Worker may automatically rewrite legacy list rows on read, so a rollback to that Worker can reintroduce data loss even when the schema is compatible; evaluate that risk and use a reviewed safe rollback build if needed.

Choose a quiet period when someone can verify the release and respond to failures. Once the checklist is complete and deployment is explicitly approved, deploy the reviewed revision with `npm run deploy`. Apply remote migrations separately only when the reviewed release needs them and they have been explicitly approved.

The last recorded production migration was `0010_pantry_items.sql` (2026-10-26); verify the current state before relying on this historical note. For future schema changes, add a numbered migration and apply it remotely before deploying code that depends on it.

## Secrets and backups

- Set or rotate the 8–12 digit production PIN with `npx wrangler secret put FAMILY_PIN`; enter it only at Wrangler's prompt.
- Coop offers are fetched weekly by the GitHub Actions workflow in `.github/workflows/coop-offers.yml`. It checks the exact store, current week, PDF store footer, printed validity dates, every displayed category count, and that the union of category cards matches the full offers list. Offers in multiple categories are published once; conflicting category mappings are marked uncertain. Unknown categories and failed checks block publication, leaving the last published catalog unchanged.
- The source is Coop's online store-offers list, not a proven complete transcription of every PDF-only offer. The Offers page displays this limitation and links to the PDF. An unclear offer price or an incomplete category list blocks the whole import.
- To enable the workflow, create a random token locally with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. Add the same value as the Cloudflare secret using `npx wrangler secret put OFFER_AUTOMATION_TOKEN`, then as a GitHub Actions repository secret named `OFFER_AUTOMATION_TOKEN`. Do not put the token in source files or commit it.
- If migration verification shows that the offer tables are missing, review and approve the pending migrations and verify a recoverable backup before applying them. The weekly action can be tested after deployment with `npm run offers:dry-run` locally or the workflow's **Run workflow** button in GitHub.
- Changes to the scraper payload or validation may require a compatible Worker deployment before the workflow runs. Follow the deployment approval checklist above, then manually run the workflow and verify its published summary; a local dry run does not publish offers.
- GitHub Actions is limited to one scheduled run per week and has a 10-minute job timeout. It has no paid fallback; if the free quota or the run is unavailable, the last published offers remain available.
- Enable GitHub Actions failure notifications for the repository and check the workflow history when offers are stale. A scheduled run that never starts cannot report its own failure, so this is not a substitute for an independent missed-run alert.
- To revoke active sessions after a rotation: `npx wrangler d1 execute veckansmat --remote --command "DELETE FROM auth_sessions"`.
- Export backups outside the repository. For example, in PowerShell use `npx wrangler d1 export veckansmat --remote --output="$env:USERPROFILE\Documents\veckansmat-backup.sql"`; on Linux/macOS use `npx wrangler d1 export veckansmat --remote --output="$HOME/veckansmat-backup.sql"`. Store backups securely and test restoration only on a separate disposable database.
- Production app: [veckansmat.veckans-mat.workers.dev](https://veckansmat.veckans-mat.workers.dev).
