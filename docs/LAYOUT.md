# Layout: nothing overlaps, nothing is cut off

How the pages keep their shape on every screen, which shared parts take care of it, and how to check it. Read this before adding a page, a window or a floating bar.

## The rules

1. Fix the shared part, not the page. A correction in one page alone is the exception.
2. A window, menu or drop-down list is drawn on the root of the workspace, never inside a card. A card, the header and an arriving page blur or move, and would become its frame.
3. A row that holds a text and buttons may wrap (`flex flex-wrap`). The text gets `min-w-0 flex-1` and moves its neighbours to the next line before it is narrower than 8rem.
4. A table stands in a box that scrolls sideways (`scroll-thin overflow-x-auto`). Columns are never left out without a card view for phones.
5. A shortened text (`truncate`, `line-clamp-*`) needs nothing else: the whole text appears on hover, on keyboard focus and on a long press.
6. No fixed heights around text. Use `min-h-*`.
7. The buttons that save, send or go on stand in `ActionBar`, as the last thing on the page, after all content. They never float (`sticky`, `fixed`), and the page gets no extra space for them. Only the tools for chosen rows of a list (People, My Notes) float, with the class `dock-aware`. A bar that stays below the header gets `stick-top`. Never a number of your own.
   Messages (`useToast`) move out of the way of an `ActionBar` and of the buttons of a window by themselves.
8. A shortcut that floats on every page lies in the page margin (32px, on a phone 16px), like the feedback button, and never on the page.
   The space that keeps the end of a page clear of the floating buttons is the padding of `main` (`page-end`, from `--below`). A new floating button changes `--below` and nothing else. Never put padding or margin on the frame (`.ws`): the side menu would end before the screen does.
9. Boxes with figures use `grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]` instead of a fixed number of columns, so that they also fit beside a menu, in another language, and when the Console switches one off.
10. White text is only for grounds that are always dark. On the accent colour use `text-(--accent-ink)`: some themes have a light accent.

## Shared parts

| Part | What it does |
| --- | --- |
| `components/ui/layer.tsx` | `Layer` draws above the page and carries the colours of its place along. `useDialog` gives a window Escape (only the newest one closes), a page that stays still behind it, Tab inside, and focus back afterwards. The list of layers (z-index) is at the top of the file |
| `Modal` in `components/ui/index.tsx` | Fits the screen, scrolls its own content, head and buttons always stay in view |
| `components/ui/ActionBar.tsx` | The buttons at the end of a page: Back and Next, Undo and Save. Lies in the page and never covers anything |
| `components/ui/popover.tsx` | Drop-downs, date fields and hints. Opens to the side with more room, is never higher than that room, stays inside the screen. Escape closes it and leaves the window behind it open |
| `components/ui/FullText.tsx` | The whole text of anything shortened |
| `Button`, `Badge` | Short texts stay on one line, long ones may take two, never wider than their place |
| `app/globals.css` | Columns of a grid cannot be pushed wider than the screen by their content. `--above` and `--below` are the free lines under the header and above the quick menu and the chat button |

Words are split with a hyphen (`hyphens-auto`) only on small tiles.

## Checking it

The checks need a running web and API with a test account and test data, and Playwright. They save nothing.

```
WEB=http://localhost:3000 APP_USER=… APP_PASSWORD=… CONSOLE_USER=… CONSOLE_PASSWORD=… node scripts/check-layout.mjs
… node scripts/check-windows.mjs
… node scripts/check-themes.mjs
```

- `check-layout.mjs` opens every page of `apps/web/app` in ten screen sizes and reports pages wider than the screen, texts and controls on each other, texts outside their box, cut texts, split words and controls that a floating bar covers. New pages are found by themselves.
- `check-windows.mjs` presses each different button of every page on a phone and on a desktop, opens every list and date field inside the windows, sends the empty form, and closes everything with Escape. All requests except reading are stopped in the browser.
- `check-themes.mjs` puts every colour theme of the header menu and of the studio on, light and dark, and measures the contrast of every text with its ground. Below 3:1 is reported as unreadable, below 4.5:1 as weak.
- `ONLY=/app/bids,/console/*` checks some pages, `SIZES=320x568`, `SCHEME=dark` and `LANG_CODE=de` choose the screen, dark and the language, `SHOTS=folder` keeps pictures.
- Something that is meant to be so is marked with `data-layout-ok`.
- Addresses with an id in them are found through links. `PARAMS='{"/app/bids/[id]":"/app/bids/…"}'` names the ones nothing links to. A page that could not be opened is listed at the end and makes the check fail.
- The checks see boxes and colours, not beauty. Look at pictures of what you changed, on a phone and on a computer.
