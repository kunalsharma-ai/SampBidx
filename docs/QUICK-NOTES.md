# My Notes and Quick Notes

Two views of the same notes. **Quick Notes** is the notepad that floats over every page of the application and of the Console. **My Notes** is the section of the menu with all notes, folders, search and reminders.

| Part | Where |
|---|---|
| Document rules, lists, limits, reminder dates | `packages/core/src/quickNotes.ts` |
| Notepad, editor, pages, saving, styles | `apps/web/components/features/notes/` (`store.ts` saves, `editor/` is the editor, `page/` is My Notes) |
| Pages | `/app/notes`, `/shared`, `/reminders`, `/bin`, one note `/:id`; the same under `/console/notes`, reached from the notepad |
| Server | `apps/api/src/notes/` (`notes.service.ts` rules, `notes.ts` addresses, `notes.job.ts` reminders) |
| Tables | `QuickNote`, `NoteFolder`, `NoteShare`, `NoteLink`, `NoteReminder`, `NoteVersion`, `NoteEvent`, `NoteFile` |
| Words | notepad `text.ts`, menu and notifications `lib/i18n-notes.ts`, pages `public/i18n/*.json` |

**Opening the notepad.** The yellow button right above SampConnect, the button in the header (with its name from 1536 pixels), `Alt+N`, `Ctrl+Alt+N` for a new note, or the command palette. Other code calls `openQuickNotes({ id })` or `openQuickNotes({ start })`. It is mounted once, in `HeaderTools`, so it stays open with its text while the pages change. Whether it is open, small or large, and on which note, is kept in the browser tab.

**Saving.** 0.7 seconds after the last key, and at once when the person leaves the field, the note or the page, or presses `Ctrl+S`. Until the server has it, the text is also kept in this browser (`sbx-note-<person>-<note>`), so a reload, a crash or a lost connection loses nothing. The line at the bottom says Saving, Saved, Offline, Syncing or Sync failed with a button to try again.

**Two devices.** Every note has a version. A change that started from an older version is refused (409), and both are kept: the stored note, and the own text as a new note. Open notes follow changes from elsewhere at once.

**Private.** `NotesService` is the only way to a note: it belongs to one person, and only people named in `NoteShare` can open it, to read or to edit. No role opens a note, neither Super Admin nor Console Admin; there is no address for it, and the activity log of the organisation says nothing about notes. Files of a note are refused by the general file address. Records linked to a note are shown only to people who may see those records.

**Deleting.** A deleted note goes to the recycle bin and stays there until its owner restores it or deletes it permanently. The bin never empties itself. When an account is deleted for good, its notes go with it.

**Versions.** An earlier text is kept when somebody else writes or after a pause, and can be brought back.

**Reminders** are sent by `NotesJob` (every 30 seconds) as notifications of the category `notes`, so each person's own notification settings apply. Repeating ones keep the hour of the person's time zone.

**Linking.** `<AddNote kind id name />` on a bid, client, vendor or project opens the notepad with a new note that is already linked, and shows how many own notes the record has. A new kind of record needs a line in `NOTE_LINKS` and in `NotesService.records`.

**Limits.** 5,000 notes of 200,000 characters, 30 files a note of 8 MB each.

**Access.** Features `quick_notes`, `notes_share` and `notes_files`, part of every organisation. The Console can close each of them for everyone, a plan, a role, a company or a person; what is stored stays stored.

**The editor** is Tiptap (MIT licence, runs in the browser, no paid service). It is loaded when the notepad is first needed. The server accepts only the parts listed in `cleanNoteDoc`; a new kind of block has to be added there as well.
