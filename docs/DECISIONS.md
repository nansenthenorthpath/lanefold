# Decisions

A log of choices that are not obvious from the code, newest at the bottom. Each entry has a date, the decision, the reason and the trade-off.

## 2026-12-15 — Name, accent colour and tagline

**Decision.** The product is called **Lanefold** (slug `lanefold`). Tagline: "Plan work in lanes. Find anything in a second." / «Плануйте роботу по колонках. Знаходьте будь-що за секунду.» Accent colour is deep teal `#0f766e`, with lighter teals for secondary marks. The wordmark is three lanes of different height next to the word, kept as plain SVG text and shapes with no borrowed marks.

**Why.** The name describes the product (lanes of a board, work that folds into done) in one easy-to-type word. A check found no npm package called `lanefold` and no product or organisation using it on GitHub, only a few small personal repositories. A teal accent reads as calm and neutral next to the red/blue defaults of most boards, and passes AA contrast on white at the 700 shade.

**Trade-off.** A few unrelated personal repositories share the name, so the name offers no uniqueness guarantee. If this becomes a public product the name needs a proper trademark search.
