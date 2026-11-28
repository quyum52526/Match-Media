import localFont from "next/font/local";

/**
 * Self-hosted brand fonts.
 *
 * These used to load through `next/font/google`, which downloads the fonts from
 * Google at BUILD time. On Vercel's iad1 builders Google sometimes answered with
 * a font URL that has no file extension, and Next 15.5's loader crashed on it
 * ("An error occurred in `next/font`. TypeError: Cannot read properties of null
 * (reading '1')", next/font google/loader.js:122). That made production builds
 * depend on Google's response. Committing the .woff2 files makes the build
 * fully offline and the same every time.
 *
 * The files are Google's own subset files (fonts.googleapis.com css2, woff2),
 * so rendering is the same as before. Google splits each family by script
 * subset. Each subset is a separate localFont with Google's unicode-range, so
 * the browser only downloads a file when the page actually uses that script.
 * All four families are SIL Open Font License 1.1, which allows self-hosting.
 *
 * CSS variables are unchanged except that Hind Siliguri now spans two
 * families; `--font-hind` combines them in app/globals.css.
 */

// next/font requires every option to be an inline literal (no shared
// constants), so Google's unicode-range strings are repeated per family.

// Bengali body: Hind Siliguri is not a variable font, so it needs explicit weights.
export const hindSiliguriBengali = localFont({
  src: [
    { path: "./HindSiliguri-bengali-300.woff2", weight: "300", style: "normal" },
    { path: "./HindSiliguri-bengali-400.woff2", weight: "400", style: "normal" },
    { path: "./HindSiliguri-bengali-500.woff2", weight: "500", style: "normal" },
    { path: "./HindSiliguri-bengali-600.woff2", weight: "600", style: "normal" },
    { path: "./HindSiliguri-bengali-700.woff2", weight: "700", style: "normal" },
  ],
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0951-0952, U+0964-0965, U+0980-09FE, U+1CD0, U+1CD2, U+1CD5-1CD6, U+1CD8, U+1CE1, U+1CEA, U+1CED, U+1CF2, U+1CF5-1CF7, U+200C-200D, U+20B9, U+25CC, U+A8F1, U+11DF0-11DF1",
    },
  ],
  variable: "--font-hind-bengali",
  display: "swap",
});

// Latin glyphs (digits, punctuation, spaces) inside `font-bengali` text. These
// were not preloaded under next/font/google either (only the `bengali` subset was).
export const hindSiliguriLatin = localFont({
  src: [
    { path: "./HindSiliguri-latin-300.woff2", weight: "300", style: "normal" },
    { path: "./HindSiliguri-latin-400.woff2", weight: "400", style: "normal" },
    { path: "./HindSiliguri-latin-500.woff2", weight: "500", style: "normal" },
    { path: "./HindSiliguri-latin-600.woff2", weight: "600", style: "normal" },
    { path: "./HindSiliguri-latin-700.woff2", weight: "700", style: "normal" },
  ],
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
  variable: "--font-hind-latin",
  display: "swap",
  preload: false,
});

// Headings (EN): Fraunces, variable wght 100–900.
export const fraunces = localFont({
  src: "./Fraunces-latin-100-900.woff2",
  weight: "100 900",
  style: "normal",
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
  variable: "--font-fraunces",
  display: "swap",
});

// Body (EN): Plus Jakarta Sans, variable wght 200–800.
export const jakarta = localFont({
  src: "./PlusJakartaSans-latin-200-800.woff2",
  weight: "200 800",
  style: "normal",
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
    },
  ],
  variable: "--font-jakarta",
  display: "swap",
});

// Headings (BN): Noto Serif Bengali. Google serves the same variable file for
// every static weight, so one file covers 400–700 (and the full 100–900 range).
export const notoSerifBengali = localFont({
  src: "./NotoSerifBengali-bengali-100-900.woff2",
  weight: "100 900",
  style: "normal",
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0951-0952, U+0964-0965, U+0980-09FE, U+1CD0, U+1CD2, U+1CD5-1CD6, U+1CD8, U+1CE1, U+1CEA, U+1CED, U+1CF2, U+1CF5-1CF7, U+200C-200D, U+20B9, U+25CC, U+A8F1, U+11DF0-11DF1",
    },
  ],
  variable: "--font-noto-bengali",
  display: "swap",
});
