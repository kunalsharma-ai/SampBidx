# 3D pictures

The pictures in `apps/web/public/art` are drawn from the scenes in this folder. They are original work: every object is built in `scenes.js` from the shapes in `kit.js`. The application itself loads only the finished WebP files, never a 3D library.

```bash
npm install --no-save three@0.170   # in this folder
node render.mjs                     # all pictures; or: node render.mjs prop-bids hero-super
```

Needs Playwright with Chromium. `SAMPLES=6` gives a quick draft. Each picture is drawn dozens of times with moved lights and averaged, which makes the soft shadows.

The scene `hero-site` is the picture at the top of the public website. After rendering, crop it to its visible part and save it as `apps/web/public/site/hero.webp`; no copy is kept in `public/art`.
