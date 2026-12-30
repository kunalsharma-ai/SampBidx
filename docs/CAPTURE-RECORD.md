# Capture & Record

Screenshots, an editor and screen recording for everybody, opened from the camera button in the header (tooltip "Capture & Record") on every page of the application and the Console. Saved captures are in **Home > Capture History**.

| Part | Where |
|---|---|
| Rules, limits, names, private data patterns, cutting | `packages/core/src/capture.ts` |
| Joining the pictures of a scrolling window | `packages/core/src/captureStitch.ts` |
| Taking pictures, recording, video, text reading, PDF, upload | `apps/web/components/features/capture/engine/` |
| Button, panel, editor, history, sharing, Console rules | `apps/web/components/features/capture/` |
| Pages | `/app/captures`, `/app/captures/shared/:token`, `/console/captures`, public `/s/:token` |
| Server | `apps/api/src/captures/` |
| Tables | `Capture`, `CapturePart`, `CaptureFolder`, `CaptureLink`, `CaptureSetting`, `CaptureRules` |
| Words | menu and notifications `lib/i18n-capture.ts`, everything else `public/i18n/*.json` |

**Loading.** Only the button is part of every page. The panel, the editor, the recorder, the video parts and the text reading are loaded when they are first needed. Other code calls `openCapture()`.

**Phone.** The header is full below 480 pixels, so the button stands there as a tab in the page margin, opposite to Feedback. Browsers on phones do not let websites see the screen. Pictures of the page work there, and pictures of the phone can be opened from the device.

## How a picture is made

- **This application** (what you see, full page, area, freeform, one part, fixed size, page without menu): the page is drawn again from its own content, without a question from the browser. Parts of other websites in a frame, such as the SampConnect chat, stay empty in these pictures. Use Capture Entire Screen for them.
- **Screen, window, other tab, area of the screen**: the browser always asks what to share. No website can avoid this question, choose for the person, or see another program without it.
- **Scrolling window**: the person shares the window and scrolls it slowly; the pictures are joined as they arrive. A website cannot scroll another program. This would need an extension or a desktop program.

## Recording

`MediaRecorder` with `getDisplayMedia`, microphone, sound of the computer, camera and an area. MP4 where the browser writes it (Chrome, Edge, Safari), otherwise WebM. Sound of the computer comes from browser tabs everywhere, and from the entire screen only in Chrome and Edge on Windows. A red bar, a red header button and the sign of the browser show that a recording runs. When this application itself is recorded, the bar is in the video; it can be moved or put into a small window of its own.

The parts of a running recording are stored in the browser every few seconds. After a crash or a closed tab it appears under Recent Captures as "Interrupted" and can be opened.

## Privacy

- Nothing leaves the device before the person saves or shares. Unsaved work stays for two days in the browser, separate for each person.
- `CapturesService` is the only way to a capture. It belongs to one person; administrators and the Console cannot open it. The Console sees only how many there are and how much space they need.
- Private data (e-mail addresses, phone numbers, prices, card, bank and tax numbers, keys and passwords) is only suggested. The person ticks what to hide. Blur, pixels and cover replace the pixels in the finished picture; the original is not stored with it.
- A link (`/s/:token`) is a random address found by its hash and stored encrypted, with an end date, an optional password, opening count and immediate closing. Too many wrong passwords block the link for a while. Links for the company only need a sign-in to the same company.
- The camera, microphone and screen are allowed for `/app` and `/console` only (`lib/frameHeaders.ts`).

## Limits and rules

The Console sets them under **Capture & Record**: length of a recording, largest recording, space per person, life of links, links outside the company, compulsory password. Uploads go in parts of 3 MB, are tried again after a lost connection, and are checked for their real file type at the end. A screenshot can have 30 MB at most. Stored captures count for the storage of the plan.

**Access.** Features `capture`, `capture_record` and `capture_share`, part of every organisation, in the Control Center like every other feature.

## Text in pictures

`tesseract.js` (Apache 2.0) runs in the browser with files of this application (`apps/web/scripts/ocr-files.mjs` copies them to `public/ocr/` before `dev` and `build`; they are not in the repository). The English model is included, so other scripts are read poorly.

Other packages: `mediabunny` (MPL 2.0, video) and `gifenc` (MIT, moving pictures). No paid service, no external address and no AI service is used. **AI summaries are not built**, because this project does not call external AI services at run time.
