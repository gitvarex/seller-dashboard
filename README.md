# Seller Dashboard

A self-hosted operations dashboard for reselling. Track inventory, sales, and
profit; photograph an item and have Gemini draft the listing; research what it
actually sells for; then cross-list it.

Runs locally against a SQLite file. Single user, no accounts, no cloud
dependency beyond the APIs you choose to connect.

---

## What it does

| | |
|---|---|
| **Inventory** | Items, photos, cost basis, storage location, quantity, aging. |
| **AI listing generation** | Upload photos → Gemini returns title, description, item specifics, keywords, and a comp search query. Every field stays editable. |
| **Price research** | Comparable eBay listings with median / 25th / 75th percentile and sell-through. |
| **Cross-listing** | eBay via the real Sell API. Mercari, Facebook Marketplace, Poshmark, and Depop via copy-and-paste packets. |
| **Sales & profit** | Per-sale fees, shipping, and COGS netted out. Margin and ROI per item. |
| **Importing history** | Pull past sales from the eBay API, or from any marketplace's CSV export. Idempotent, so re-syncing is safe. |
| **Filling in costs** | Imports know what a sale made, never what the goods cost. A guided queue asks for each missing cost, one item at a time, and pushes it through the sales and the ledger. |
| **Transactions** | A cash ledger. Sales post automatically; add supplies and subscriptions by hand. |

---

## Quick start

```bash
cp .env.example .env       # then fill in what you want (see below)
npm install
npm run db:migrate         # create the SQLite database
npm run db:seed            # optional: 12 demo items so the dashboard isn't empty
npm run dev
```

Open http://localhost:3000.

`npm run dev` is the development server: it recompiles as you edit, which makes
pages take one to three seconds. For actual day-to-day use run the production
build instead — same app, roughly 25x faster:

```bash
npm run serve              # builds, then serves on http://localhost:3000
```

**The app runs with nothing configured.** AI generation and comp research
report that they need keys instead of failing silently, and you can enter
everything by hand. Add credentials when you want those features.

To clear the demo data before entering your own: `npm run db:reset` then delete
the seeded items, or edit `prisma/seed.ts` and re-run it.

---

## Configuration

All secrets live in `.env`, never in the database.

### Gemini — AI listing generation

Get a key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey).

```bash
GEMINI_API_KEY="..."
GEMINI_MODEL="gemini-2.5-flash"   # or gemini-2.5-pro for harder identifications
```

### eBay — comps and cross-listing

Create an app at [developer.ebay.com/my/keys](https://developer.ebay.com/my/keys).
You get a separate key pair for sandbox and production; start with sandbox.

```bash
EBAY_ENV="SANDBOX"                # switch to PRODUCTION when you've tested
EBAY_CLIENT_ID="..."
EBAY_CLIENT_SECRET="..."
EBAY_REDIRECT_URI="..."           # the RuName from your eBay app config
```

Then in the app: **Settings → Connect eBay account**, and fill in your business
policy IDs. eBay rejects a listing without a shipping policy, payment policy,
return policy, and inventory location — you create those once in your eBay
account settings.

### App secret

```bash
APP_SECRET="$(openssl rand -base64 32)"
```

Encrypts eBay OAuth tokens at rest (AES-256-GCM). Rotating it invalidates
stored tokens; you'll be asked to reconnect.

---

## Things worth knowing before you rely on this

These are real constraints, not missing features.

### Sold prices need a limited-release eBay API

eBay's public **Browse API** returns only *currently active* listings. Active
asking prices skew high — the listings still sitting there are
disproportionately the overpriced ones.

Real sold prices come from the **Marketplace Insights API**, which is
limited-release: you apply to eBay for the `buy.marketplace.insights` scope and
most developer accounts don't have it. (The old Finding API `findCompletedItems`
call that older guides mention was retired, so it isn't an alternative.)

The app handles this honestly: if your keys have Insights access, you get sold
comps. If not, it says so plainly and labels the numbers as **asking prices**
rather than passing them off as sold data. You can also enter sold comps by
hand on the item page, which is what most resellers end up doing.

### Only eBay can be published to automatically

Mercari, Facebook Marketplace, Poshmark, and Depop have **no public listing
API** for individual sellers. Driving their web UIs with a headless browser
violates their terms of service and reliably gets seller accounts banned, so
this app doesn't do it.

What it does instead: generates a finished, marketplace-shaped packet — title
trimmed to their limit, description in their conventions, their condition
vocabulary, hashtags where those matter, photos in order — with per-field copy
buttons. The paste takes under a minute. Adapters are marked `api` or `export`
throughout the UI so it's always clear which is happening.

If you get partner API access to any of them, implement `MarketplaceAdapter`
in `src/lib/marketplaces/` and register it — nothing else changes.

### Imported history has gaps you should know about

**Sales → Import past sales** brings in completed orders two ways: the eBay
Fulfillment API (automatic, and carries the *real* fees eBay charged), and a
CSV export from any marketplace (the only option for Mercari, Poshmark, Depop,
and Facebook, and for eBay history older than their API window).

Both are idempotent — every row is keyed on the marketplace's own order ID, so
re-running a sync over an overlapping period updates figures instead of
duplicating sales. That's worth doing: marketplaces revise fees for days after
a sale.

Three things imports genuinely cannot know, all of which are flagged in the UI
rather than papered over:

- **Cost basis of items you never tracked.** An imported sale with no matching
  inventory gets a placeholder item with no cost, so its profit reads as pure
  revenue until you say what it cost. **Sales → Fill in missing costs** walks
  them one at a time (see below).
- **Postage.** Order feeds carry what the buyer paid for shipping, not what
  you paid the carrier. It records $0 until you fill it in.
- **Fees, when the source omits them.** Then standard rates are estimated and
  the run says so. Map a fee column if your export has one.

### Depop exports

Depop's sales report is the awkward one, and the importer compensates:

- **No order id of any kind.** One is derived from the sale's date, time, and
  buyer, which is stable across exports, so re-importing an overlapping period
  still updates rather than duplicates. It is deliberately order-level, so the
  several rows of a Depop bundle reassemble into one order with the fees spread
  across its items.
- **No title column.** The listing copy lives in `Description`; its first line
  is used, or its first sentence when a seller wrote everything as one
  paragraph.
- **`Buyer Marketplace Fee` is not yours.** Depop charges it to the buyer on
  top of the price. Mapped as a selling fee it would understate profit, so that
  column is refused.
- **`Buyer shipping cost` is not yours.** The buyer pays Depop for postage and
  Depop issues you the label, so you neither pay for it nor receive that money.
  Depop's `Total` column includes it because that is what the *buyer* paid, not
  what you are owed — counted as revenue it overstates takings by the whole
  shipping bill. (You do pay the processing fee on it, since that is charged on
  the Total.) `USPS Cost` is mapped for the case where Depop does bill you for
  a label; it is normally zero.
- **`Boosting fee`** is real advertising spend and posts to the ledger.
- **Fully refunded sales are skipped**, since counting them as revenue would
  inflate takings and then ask you to cost stock that came back. The import
  report lists each one.
- **`N/A` in the SKU column is treated as empty.** Taken literally it matches
  every row to the first one.

### Matching

Sales are matched to inventory by SKU first, then by exact title. Title
matching is deliberately strict — a fuzzy match that attaches a sale to the
wrong item corrupts that item's history silently.

### Filling in missing costs

Because the cost gap is the one that makes every profit figure wrong, it gets
its own screen rather than a filter you have to remember to visit:
**Sales → Fill in missing costs** (`/sales/costs`). The dashboard and sales
pages both carry a banner to it whenever anything is outstanding, saying how
much profit is overstated.

It presents one item at a time — what it sold for, what landed after fees and
postage — with a single field. Type a number, press Enter, next item. The
projected profit updates as you type, so a cost that turns the sale into a loss
is obvious before you commit it. `Undo last` steps back and overwrites what it
just wrote.

Two answers other than a number:

- **It was free** records a genuine zero — a gift, a bundle freebie, found
  stock — and settles the item.
- **I don't know** parks it. The profit stays overstated, but it's now a
  recorded decision, noted on the item, and it stops interrupting the ones you
  can still answer.

That distinction is why `Item.costConfirmedAt` exists alongside `costBasis`: a
bare cost of zero can't tell "free" apart from "nobody has said yet", and
without it a free item would sit in the queue forever and the books could never
read as complete.

Answering an item does three things: sets the item's cost, fills the cost on
every sale of it that was still blank (scaled by units — a cost is per unit),
and posts the purchase to the ledger, dated to the earliest sale when no
purchase date is known. Snapshots that already carry a real number are left
alone, so backfilling can't restate settled history.

### The AI writes drafts, not final copy

The prompt forbids inventing model numbers, sizes, or materials it can't read,
and forbids asserting authenticity or that an item is tested and working unless
your notes say so. It's required to disclose visible flaws and to return an
explicit `uncertainties` list of things to verify in hand.

It's still a model looking at photographs. Read what it wrote before you list.

### Fee estimates are estimates

`FEE_DEFAULTS` in `src/lib/money.ts` holds standard published rates per
marketplace. They pre-fill the sale form; they are not your actual payout.
Category, store subscription, and promoted-listing spend all move the number.
Overwrite the fee fields with the real figures from your payout report — the
recorded sale uses whatever you confirm, and cost basis is snapshotted at sale
time so later edits never rewrite history.

---

## Receipts and invoices

Every item and every sale can carry documents: **Receipts & documents** on an
item page for what you paid, and the paperclip in the **Paperwork** column of
the sales tables for what the marketplace billed and collected. PDFs and photos
both work, and files open in a new tab rather than downloading.

The point is evidence. A cost basis you typed is an assertion; the receipt
behind it is what survives an audit.

These files are stored in `private/attachments/`, deliberately **not** in
`public/`, where listing photos live. A listing photo is meant to be fetched by
strangers — marketplaces pull them by URL. A receipt carries a name, an
address, and often the last four of a card, so it is served through
`/api/attachments/<id>` instead, looked up by row rather than by path. The
directory is gitignored.

Originals are stored byte-for-byte. Listing photos get re-encoded and
downscaled; a receipt is evidence, and recompressing it weakens the thing it
exists for.

---

## Checking and repairing an import

Older versions of the importer got some columns wrong. `npm run db:doctor`
reads the database and says which of those mistakes, if any, are actually in
it — bundles merged with each other, buyer shipping counted as revenue, export
footers imported as items, products collapsed by a placeholder SKU, postage
that was never picked up.

```bash
npm run db:doctor                      # read-only; changes nothing
npm run db:repair -- --all             # apply every repair it suggests
```

The repairs are targeted and **keep every cost already entered by hand**. That
matters more than it sounds: clearing and re-importing is trivial for the
machine and expensive for the person who spent an evening costing two hundred
sales. Where a repair genuinely cannot preserve an answer — splitting two
bundles that had been merged into one — only the affected rows go back into the
cost queue.

Postage is recoverable because each imported sale keeps the CSV row it came
from, so a column an old mapping missed can be read back later without
re-importing anything.

---

## Running it as your actual business system

### Use the production build

`npm run dev` exists to develop against. It recompiles routes on demand, so
every page costs a second or three. `npm run serve` builds once and serves the
result: measured on the same machine and the same data, pages went from
1.0-2.7s to 0.03-0.08s. If the app feels slow, this is almost always why.

Rebuild (`npm run serve` again) after pulling changes or editing `.env`.

### Clear the demo data before your first real item

```bash
npm run db:clear           # asks you to type DELETE
npm run db:clear -- --all  # also drops settings and marketplace connections
```

Removes every item, sale, listing, ledger entry, and uploaded photo. Settings
and your eBay connection survive unless you pass `--all`, so you don't have to
redo the OAuth flow for nothing.

### Back up, because it is one file

Everything lives in `prisma/dev.db`. That is convenient right up until the
moment it isn't.

```bash
npm run db:backup          # snapshot to backups/, keeps the last 30
```

It uses SQLite's `VACUUM INTO`, so the snapshot is consistent even with the app
running — unlike copying the file, which can catch a half-finished write.
Restoring is a file copy:

```bash
cp backups/seller-2026-09-10T12-00-00.db prisma/dev.db
```

Photos are files, not database rows, so include `public/uploads` in whatever
offsite backup you use (Time Machine, iCloud, rsync). The `backups/` directory
is gitignored.

To run it nightly, add a cron entry:

```
0 2 * * * cd /path/to/seller-dashboard && /usr/local/bin/npm run db:backup
```

### There is no login

This is a single-user app with no authentication of any kind. On `localhost`
that's fine — only you can reach it.

It stops being fine the moment you expose it: anyone who can reach the port has
full access to your inventory, your sales, your costs, and your connected eBay
account. So don't port-forward it or put it on a public IP. If you want to use
it from your phone while photographing stock, put both devices on something
private like Tailscale rather than opening a port, and set `APP_URL` to the
address you actually use so eBay's OAuth callback lands in the right place.

### Photo sizes

Photos are stored at 1600px on the long edge, which is what marketplaces want
for zoom. The copy sent to the AI is downscaled to 1024px first: Gemini tiles
images into 768px squares and bills per tile, so the smaller copy costs about a
third of the image tokens and 86% fewer uploaded bytes, while staying legible
enough to read a size tag. Tune with `AI_PHOTO_MAX_EDGE` and
`AI_PHOTO_QUALITY` if your items need more or less detail.

---

## Project layout

```
prisma/
  schema.prisma        Data model
  seed.ts              Demo data
src/
  app/
    page.tsx           Dashboard
    inventory/         List, detail, new-item flow, server actions
    listings/          Cross-marketplace listing view
    sales/             Sales with profit breakdown
    sales/import/      eBay API sync and CSV import
    sales/costs/       Guided backfill for costs the imports couldn't know
    transactions/      Cash ledger
    settings/          Keys, eBay connection, listing defaults
    api/               Uploads, AI generation, research, eBay OAuth
  components/
    ui/                Buttons, fields, tables, badges
    charts/            Revenue line chart, marketplace bars
  lib/
    money.ts           Profit engine — integer cents, fees, margin, ROI
    metrics.ts         Dashboard aggregations
    cogs.ts            Cost backfill: the queue, and pushing a cost through
    ai/                Gemini client + response schema
    research/          Comp providers and statistics
    marketplaces/      Adapter interface, eBay adapter, export adapters
    sync/              Order import: eBay Fulfillment API, CSV, shared pipeline
    ebay/              Auth, Browse, Sell API
```

### Notes on a few decisions

**Money is stored as float dollars but summed as integer cents.** Float
addition across hundreds of rows drifts; every aggregate goes through
`toCents`/`fromCents` in `src/lib/money.ts`.

**Photos are re-encoded on upload.** This strips EXIF — phone photos carry GPS
coordinates, and you don't want your home address embedded in a public listing
photo — fixes orientation, and caps the long edge at 1600px.

**Cost basis is copied onto each sale.** Editing what an item cost you later
won't silently rewrite past profit.

**Imports recompute rather than increment.** Units sold is derived by summing
an item's sales rows, so importing the same file twice can't double-count it.
The same goes for the ledger: an import replaces a sale's auto-generated
entries instead of appending to them.

**Status columns are strings, not enums.** SQLite has no enum type; the unions
in `src/lib/enums.ts` are the source of truth and are enforced with zod at the
application boundary.

**One palette for UI and charts.** The categorical series slots were run
through a colorblind-safety validator against both the light and dark
surfaces. Three slots fall below 3:1 contrast on the light surface, which is
why every chart using them ships direct value labels or an adjacent table.

---

## Scripts

```bash
npm run dev          # dev server
npm run build        # production build
npm run typecheck    # tsc --noEmit
npm run lint         # eslint
npm run db:migrate   # apply migrations
npm run db:seed      # load demo data
npm run db:reset     # drop, re-migrate, re-seed
npm run db:studio    # Prisma Studio
```

---

## Moving off SQLite

The data model has no SQLite-specific SQL. To move to Postgres: change the
`datasource` provider in `prisma/schema.prisma`, swap
`@prisma/adapter-better-sqlite3` for the Postgres adapter in `src/lib/db.ts`,
point `DATABASE_URL` at your database, and re-run migrations. Photo storage
would need to move to object storage — `src/lib/uploads.ts` is the only place
that touches the filesystem.

**There is no authentication.** Before putting this anywhere reachable from the
internet, add some.
