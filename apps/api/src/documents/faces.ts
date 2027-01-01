/** The typeface of every document: Source Sans 3, with DejaVu for letters it does not have. */
export const FACE = "Source Sans 3", FACE_SEMI = "Source Sans 3 SemiBold";
export const FACE_FILES = { body: "SourceSans3-Regular.ttf", semi: "SourceSans3-SemiBold.ttf", bold: "SourceSans3-Bold.ttf" } as const;
export const WIDE_FILES = { body: "DejaVuSans.ttf", semi: "DejaVuSans-Bold.ttf", bold: "DejaVuSans-Bold.ttf" } as const;
/** Its letters are small for their point size. Drawn this much larger they read like other fonts, and a line keeps the height the layouts are made for. */
export const FACE_GROW = 1.06;
