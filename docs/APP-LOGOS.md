# Logos of the Sampledge applications

Wherever SampBidx names another application of the family in a heading, a button, a card, a table or a notification, its official animated logo stands there. The artwork is Kunal's own, unchanged. Never redraw it and never use another picture for these applications.

## Files

`apps/web/public/apps`

| File | Use |
| --- | --- |
| `<key>.svg` | Animated icon |
| `<key>/logo-light.svg`, `<key>/logo-dark.svg` | Animated full logo, for light and for dark backgrounds |
| `<key>/icon.png`, `<key>/logo-light.png`, `<key>/logo-dark.png` | Still pictures, for people who want no movement and for e-mails |

Keys: `sampforce`, `sampbidx`, `samptrek`, `sampconnect`, `sampcrew`, `sampcode`, `sampaudience`, `talk2tax`.

- The round SampConnect button on every page shows a plain white messages icon, not the logo: its look is fixed by the SampConnect master prompt, and nothing on it may move for ever.
- **SampConnect** has one logo only, a sign without the name. It reads on light and dark, and the name is written beside it. Its `icon.png` is a still picture of the supplied file.
- **SampAudience:** the files are called "SampAudience-A", the artwork itself says "SampAudience".
- **Supply 360:** no logo was supplied and SampBidx does not name it anywhere. Add it to the list below when the file arrives.

## Parts to use

`apps/web/lib/apps.ts` holds the list. `apps/web/components/brand/AppBrand.tsx` holds the parts:

| Part | Where |
| --- | --- |
| `AppMark` | The icon beside a name. `tile` puts it on white with a running band of light in its colours. `still` is for long lists |
| `AppWordmark` | The full logo in heads of pages and on cards. Picks light or dark by itself |
| `AppName` | A name with its icon in front, in tables and lists |
| `app-stage` with `glowOf(app)` | A panel lit in the colours of the application |

`FeatureIcon` shows the logo by itself when it gets the key of the feature. Links above a page find it by their text.

## Rules

- **Movement:** the drawings move by themselves. With "reduce motion" on the device, or animations switched off in SampBidx, the still picture is shown and the light stands still. Two of the supplied icons (SampForce, SampAudience) have no such rule inside, so always use the parts above and not a plain `img`.
- **Rights:** a logo never shows an application that was not given to the organisation. The family on the Integration Overview leaves such an application out.
- **State:** a logo is never a sign that something is connected. That is only said by the state badge after a real test.
- **E-mail:** mail programs do not play animated drawings. Notifications about SampTrek projects and failed connections carry the still logo inside the message (`mailAppLogo`). After a logo changes run `node scripts/mail-app-logos.cjs` in `apps/api`.
- **Client papers:** quotations and mails to clients and vendors carry the organisation's own logo, never these.
