# QuickCalc

The calculator that floats over every page of the application and of the Console. It never changes a record by itself.

| Part | Where |
|---|---|
| Engine: parser, precision, business tools, settings | `packages/core/src/quickCalc.ts` |
| What each key does | `packages/core/src/quickCalcPad.ts` |
| Button, floating panel, tools, history, settings, words in six languages, styles | `apps/web/components/features/calculator/` |
| A person's settings and history | `apps/api/src/calculator/calculator.ts`, tables `CalculatorSetting` and `CalculatorEntry` |

It is mounted once, in `HeaderTools`, which both shells show. The panel itself is drawn into the workspace element, outside the header.

**Opening it.** Header button, `Alt+C`, or the command palette (`Ctrl+K`), which also answers a calculation typed there. Other code can call `openQuickCalc("12*3")`.

**Rules of calculation**
- Decimal arithmetic with 60 digits; nothing is run as code. An exact answer is shown in full up to 24 digits, an endless one with 16 and the note "rounded". Going on with it uses the full number: 1 ÷ 3 × 3 = 1.
- `200 + 10%` is 220, `200 × 10%` is 20. `-2²` is -4. `2^3^2` is 2^9. `-7 mod 3` is 2, as in a spreadsheet. Commas only group digits; `1,5` is refused.
- Business tools round amounts to two decimals, half away from zero. Tax and amount, and CGST and SGST, always add up.

**Insert.** The number field used last is the target (`type="number"`, or `inputMode` decimal or numeric). An empty field takes the number at once; a filled field, or one that takes fewer decimals, asks first. It never submits or saves.

**Private.** Every query is tied to the signed-in person, and no address shows somebody else's calculations. The newest 100 are kept. Switching the history off deletes them. The unfinished calculation stays in the browser tab and is removed when another person signs in there.

**Layers.** Over the page and the SampConnect panel (z 41), under an open header menu (29), over an open dialog (55). On first opening it stands beside the SampConnect button and panel.

**When User & Access Management (PR 29) is in main** its list `route-access.ts` needs these lines, because everybody may use the calculator:
`"GET /calculator": "own", "PUT /calculator/settings": "own", "POST /calculator/history": "own", "DELETE /calculator/history": "own", "DELETE /calculator/history/:id": "own"`
