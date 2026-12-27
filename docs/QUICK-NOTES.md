# Quick Notes

The notepad that opens over every page of the application and of the Console. What somebody types is saved by itself; there is no Save button.

| Part | Where |
|---|---|
| Titles, search, limits | `packages/core/src/quickNotes.ts` |
| Button, floating notepad, saving, words in six languages, styles | `apps/web/components/features/notes/` |
| The notes of a person | `apps/api/src/notes/notes.ts`, table `QuickNote` |

It is mounted once, in `HeaderTools`, beside QuickCalc, and shares its floating, dragging and layers (`useFloat.ts`, `.qc-float`).

**Opening it.** Yellow header button, `Alt+N`, or the command palette (`Ctrl+K`). Other code can call `openQuickNotes()`. It opens on the note used last with the cursor at the end, or on an empty page. On a Mac, `Alt+N` stays free inside fields of the page, where it writes ñ.

**Saving.** While somebody types, the note goes to the server every 0.7 seconds, and at once when they leave the field, the note, the tab or the page. What is not stored yet is also kept in the browser tab, so a reload or a lost connection loses nothing; it is tried again every 5 seconds and as soon as the connection is back. The line at the bottom always says whether the note is saved.

**Two pages or devices.** Every note has a version. A change that started from an older version is refused (409), and the notepad keeps both: the stored note, and the own text as a new note.

**Private.** Every query is tied to the signed-in person. No address shows somebody else's notes, and no log contains their text. Deleting is final after the Undo line has gone. The notes of an account go when the account is deleted for good.

**Limits.** 300 notes of 20,000 characters each. Plain text: no pictures, no files, no sharing.

**Access.** Feature `quick_notes`, part of every organisation without being named in its plan. The Console can close it for everyone, a plan, a role, a company or a person; the notes stay stored.
