# Tiered Pack Pricing (4 / 6 / 9 / 12)

Each product gets four optional pack tiers. Each tier has its **own cost** and **own sell price**. Stock is tracked in **base units**: selling a pack of N deducts N units.

## Data model (Dexie products table)

Add an optional `packs` field to the product:

```ts
type PackTier = { size: 4 | 6 | 9 | 12; cost: number; price: number; barcode?: string; enabled: boolean }
type Product = {
  ...existing fields,
  // existing `cost` and `price` stay as the "single unit" tier
  packs?: PackTier[] // up to 4 entries, one per fixed size
}
```

- Backward compatible: old products without `packs` work as before.
- A pack is "available" only when `enabled` and `price > 0`.
- Stock stays a single integer in base units.

## Products page (`src/routes/_authenticated/products.tsx`)

In the product create/edit dialog, add a **Pack Pricing** section: a small 4-row table (sizes 4, 6, 9, 12) with columns *Enabled · Cost · Sell price · Barcode (optional)*. Empty/disabled rows mean "not sold in this pack."

Product list shows a compact badge row like `4·10 / 6·9 / 9·5 / 12·6` for products that have pack tiers.

## POS (`src/routes/_authenticated/pos.tsx`)

- **Product tile**: if the product has any enabled pack, show a small selector chip group `Unit · 4 · 6 · 9 · 12` (only enabled ones). Tapping a chip adds that pack to the cart at its tier price.
- **Barcode scan**: if scanned code matches a pack `barcode`, add that pack directly; otherwise falls back to the unit barcode (existing behavior).
- **Cart line**: stores `{ productId, packSize: 1|4|6|9|12, unitPrice, qty }`. Line subtotal = `unitPrice * qty`. Display shows e.g. `Cola — Pack of 6 × 2`.
- **Checkout**:
  - Stock deduction per line = `packSize * qty` base units (atomic check across all lines, same as today).
  - `sale_items` row stores `pack_size`, `unit_price` (the pack price), `cost` (the pack cost — for profit reports), `qty`, and a computed `base_units = pack_size * qty` for inventory math and reports.

## Reports & inventory

- Profit report uses the stored per-line `cost` and `unit_price` (so each pack's margin is correct).
- Inventory quantity remains in base units. Low-stock thresholds unchanged.
- Stock movements record `base_units` moved, with a note like `Sale #123 — 2× pack of 6`.

## Validation

- Per pack tier: `cost >= 0`, `price >= 0`, and a soft warning (not block) if `price < cost`.
- At least one of {unit price, any enabled pack} must be set before saving a product.

## Migration

Dexie schema bump: add `packs` as an indexed-free optional field. Existing rows untouched. No data migration needed.

## Out of scope (per your answers)

- No per-pack stock counters.
- No custom pack sizes — fixed 4 / 6 / 9 / 12 only.
- No automatic "best pack price" suggestion at POS — cashier picks the pack.
