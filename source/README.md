# Choom // Deck Lab

Personal Cyberpunk TCG collection and deck builder. No framework, installation, account, database, or API key required. Node.js 20+ is needed to run the local server.

## Run

The easiest option is `release/Choom-Deck-Lab.html`: open it directly in Edge, Chrome, or Firefox. All card images, data, styles, and application code are embedded. No server, installation, or internet connection is needed. Keep the file at the same location when using browser autosave, and export regular backups. Generate it again after editing with `node scripts/package-standalone.mjs`.

Double-click `Start-Deck-Lab.cmd`, or run `npm start` in this folder and open http://127.0.0.1:4173 in your browser. Keep the server window open while using the app. Stop it with Ctrl+C. The data and all 152 English card images are included, so the card browser works without internet once the local server is running. The interface uses system fonts and works entirely offline.

## Use

- Add owned copies with each card's **Owned âˆ’ / +** controls, or enter the quantity directly.
- **Import collection** accepts pasted lists and uploaded text files in `2 Bonnie and Clyde` format. It previews all matches, combines duplicates, tolerates curly quotes and accents, and blocks imports until unknown lines are fixed. Choose add or replace.
- Search card names, rules, numbers, and tags. Filter by ownership, color, type, rarity, cost, RAM, tags, keyword, set/printing, sellability, deck membership, and Legend RAM. Choose grid/list views and several sort orders.
- Unowned cards are grey. Click a card for its full-color artwork, rules, stats, and printing metadata.
- Use **+ Deck** to add owned or unowned cards to a planned deck. Pick three Legends, then 40â€“50 other cards. The app checks copy limits, color RAM caps, and the source legality marker. Missing copies are counted separately from construction issues.
- Decks save automatically. Create, rename, duplicate, delete, and switch decks. Import/export decks as standard text and export a missing-copies list.
- Collection counts combine all artwork, edition, and language printings of the same card. The dataset has 152 unique cards and 862 printing records, with one English image for each card.
- **Backup** downloads all collection/deck data as JSON. **Restore** validates the backup and previews its totals before replacing the current browser's data.

Storage is browser localStorage. It is separate for every origin, browser, and device. Moving from the local app to a hosted URL requires Backup/Restore. Clearing browser site data removes local records. No cross-device synchronization is provided.

## Data sources

Snapshot retrieved 2026-11-11 UTC.

1. [Official Cyberpunk TCG portal](https://cyberpunktcg.com/cards) and its public `https://api.netdeck.gg/api/cards/cyberpunk` catalog: names, rules, statistics, classifications, keywords, English default art, and printing metadata. The API caps each response at 100 cards, so pagination is required.
2. [Cyberpunk TCG Simulator](https://cyberpunk-tcg-sim.online/), public `/api/cards/catalog`: catalog cross-check and local artwork mirror for the 150 cards in its pool.
3. [ChoomBattler](https://choombattler.com/decks), public `https://api.choombattler.com/trpc/cards.list`: full 152-card cross-check and legality markers. Its [deck building reference](https://choombattler.com/deck-building) supplies the construction rules.

Rebecca: Having a Moment is marked `not-legal` and has unpublished RAM/rules in the source catalog. It remains available for collection tracking and is flagged in decks. A legal deck may include different full-name Legends of the same character. Construction checks do not cover future bans or event-specific rules.

To refresh the catalog and images with an internet connection, run `node scripts/refresh-cards.mjs`, then run `npm test`. The UI consumes `dist/data/cards.json`; the scraper fails if pagination, names, or required downloads are incomplete. Deploy updated static files after refreshing a hosted copy.

## Checks

Run `npm run check`. Tests cover exact sample import, Unicode name matching, bad input, duplicate accumulation, complete catalog and image files, ownership filters, RAM rules, missing copies, legal deck construction, and backup validation.

## Hosting

The complete application is in `dist/`. Serve that directory on any static web host. There is no server-side user data and no runtime card API dependency. The repository contains its private Site manifest at `.openai/hosting.json`.

Unofficial, noncommercial personal fan tool. Card names, art, and marks remain the property of their respective owners. Not affiliated with or endorsed by CD PROJEKT RED or WeirdCo.

## Version 1.1 repair

The offline packager now uses replacement callbacks so JavaScript containing `$$` and `$&` is embedded without alteration. The old replacement string silently rewrote application code and caused a duplicate `$` declaration, preventing startup. The generated script is checked before it is saved, and the standalone regression test parses the exact emitted HTML and compares its application code with the source.

The interface has larger artwork, a clearer filter sidebar and deck panel, consistent icons, stronger text contrast, and a mobile deck drawer. Empty Legend slots clear conflicting filters. Enter saves a deck name without reopening the dialog. The localStorage key and backup schema remain compatible with version 1.0.

Run `npm test` for catalog, logic, backup and generated HTML checks. `npm run build` regenerates the offline HTML. The browser smoke test is optional developer tooling: with Playwright available, run `npm run test:browser`. `PLAYWRIGHT_MODULE` can specify an existing Playwright module directory, `BROWSER_EXECUTABLE` an installed Chrome or Edge executable, and `APP_URL` a local server URL. Without `APP_URL`, it tests the offline HTML directly, including clicks, imports, downloads, restore, persistence and responsive layouts. It uses an isolated temporary browser profile.

## Version 1.2: named collections and deck sources

Create or import separate named collections using the collection editor bar. Each deck retains an ordered list of eligible collections. Catalog availability combines those sources; quantity controls always edit only the selected collection. Source labels and card details expose ownership per collection. The source filter narrows the catalog to a selected owner.

Deck copies are allocated from top to bottom by source priority. Per-card assignments choose exact quantities instead. Sources & copies filters the completed deck by supplying owner, missing copies, or unassigned copies and exports owner-specific pull lists or a grouped report. Quantities are not reserved across different saved decks. Changing eligible sources returns assignments to auto; changing one deck-card quantity returns only that card to auto. Renaming preserves identity, duplication copies source settings independently, and deleting a collection preserves deck card lists.

Schema version 2 backups include every collection, per-deck source selection and manual copy assignment. The existing browser storage key remains unchanged. Version 1 data and backups migrate into My collection; browser migration keeps the original serialized state under the before-collections key. Invalid data is not overwritten.

Run `npm test` for 20 logic, migration, validation and generated-file checks. `npm run test:collections-browser` exercises separate imports, pooled counts, filters, source priority, manual allocation, pull-list downloads, independent decks, migration, backup/restore and responsive controls. It accepts the same browser environment variables as the original smoke test.
