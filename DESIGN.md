# Design System — ReturnDesk

Built world: **Precision Metrology & Quality-Control Receiving Bay Workbench** (`operate` mode, `code-led`, seed key `4faa3090`, degraded concept roll with no external challengers).

## Color Tokens (`app/globals.css`)

- **Canvas:** `#F5F6F8` (`--color-canvas`) — cool daylight workbench surface.
- **Surface:** `#FFFFFF` (`--color-surface`) — flat inspection sheets separated by 1px hairline rules.
- **Muted Surface:** `#F0F2F5` (`--color-surface-muted`) — table hover washes, photo mat backing, secondary actions.
- **Ink:** `#14181F` primary, `#495261` secondary, `#636D7C` tertiary.
- **Hairlines:** `#DDE2E8` (`--color-rule`) standard, `#C2CAD4` (`--color-rule-strong`) input borders and interactive strokes.
- **Single Accent:** Deep Industrial Cobalt `#134E8E` (`hover #0E3E73`, soft wash `#EEF4FA`, rule `#B8D0E8`).
- **Semantic Outcome Tokens:**
  - Pass / Low Risk / Approved: `#157347` on `#ECF8F1` (`--color-ok` / `--color-ok-soft`).
  - Soft Warning / Medium Risk / Review: `#A35200` on `#FEF5E7` (`--color-warn` / `--color-warn-soft`).
  - Fail / High Risk / Held / Rejected: `#B42318` on `#FEF2F1` (`--color-bad` / `--color-bad-soft`).

## Typography

- **Primary UI & Headings:** `Public Sans` (`400, 500, 600, 700`) via `next/font/google`.
- **Data / IDs / Hashes:** `JetBrains Mono` (`400, 500, 600`) strictly for order IDs, serial numbers, invoice numbers, dHash hex strings, fraud flag codes, and tabular currency/timings (`tabular-nums`).
- **Minimum UI size:** `12px` (`text-xs`) floor across badges, table meta, and labels.
- **Prose measure:** `max-w-[65ch]` / `max-w-[68ch]` on narrative summaries and staff report sections.

## Surface & Component Grammar

- Flat single-sheet inspection panels (`rounded-md border border-rule bg-surface`) divided internally with 1px horizontal/vertical hairlines (`divide-x`, `divide-y`, `border-b`, `border-t`).
- Borderless tinted outcome chips (`StatusBadge`, `EligibilityBadge`, `RiskPill`, `ActionTag`) for rapid triage scanability.
- No kicker/eyebrow labels above headings, no gradient text, no glassmorphism, no thick colored left/right border stripes, no hover animations on product photos.
- Themed browser surfaces: `::selection`, `caret-color`, `:focus-visible` outline (`#134E8E`), thin neutral scrollbars, `prefers-reduced-motion` safety rule.

## Raster Asset Provenance (`public/demo/`)

All 5 images are synthetic demo photographs generated during this session via `image-generator` (`generate_image`) and resized via ImageMagick (`magick`) to `960×720` PNG:

| Path | Provenance | Real dHash (64-bit) |
|---|---|---|
| `public/demo/phone-cracked.png` | Generated `phone_cracked_1797661184067.jpg` → resized PNG | `87193870c1e3650f` |
| `public/demo/phone-cracked-dup.png` | Derived from `phone_cracked_1797661184067.jpg` (24×18 shave + subtle modulate) → resized PNG | `07193870c1c3652f` (Hamming dist `3` vs Scenario A) |
| `public/demo/headphones-box.png` | Generated `headphones_box_1797661196140.jpg` → resized PNG | `0d0d0e27e6f4e7ce` |
| `public/demo/tablet-intact.png` | Generated `tablet_intact_1797661207042.jpg` → resized PNG | `6c2d39f8f163271e` |
| `public/demo/speaker-worn.png` | Generated `speaker_worn_1797661215966.jpg` → resized PNG | `9f8943c171391903` |

## Impeccable Detect Verification Summary

- **Static scan** (`impeccable detect --json app components`): `0` findings (`[]`).
- **Resolved during live Puppeteer pass** (`1280×800` and `390×844`): fixed `skipped-heading` (`h2`→`h3` in `MarkdownReport`), `undersized-ui-text` (removed `10px`), `tiny-text` (removed `11px`), mobile `text-overflow` (removed `truncate` on scenario descriptions), desktop `line-length` (`max-w-[68ch]` on report lists), and `first-viewport-column-overflow` (rebalanced `/dashboard/[id]` so visual evidence + AI report + approve/override/escalate sit above the fold).
- **Remaining low-severity warnings:** 1 `nested-cards` per route on `/`, `/dashboard`, `/dashboard/RET-2042` (intentional flat hairline data panels/chips inside white inspection sheets) and 1 `cramped-padding` on `/return` (native `<form>`/`<select>` box measurement).
