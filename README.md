# Aeolune

Aeolune is the home of **The Bronze Mage** (German: *Der Bronzemagier*), an ongoing bilingual manga. The site is free to read and is served as a pure static site (plain HTML, CSS, vanilla JavaScript) with an optional serverless admin API.

**Live site:** [https://aeolune.com](https://aeolune.com)

## Features

- Bilingual (EN / DE) dark bronze design with a subtle paper texture
- Welcome pages with two "door" cards and a diagonal manga-page peek
- Chapter selection grid with 25 identical cards (Chapter 1 and 2 live, the rest coming soon)
- Full-screen manga reader with a smooth page-flip animation, keyboard navigation (arrow keys, Escape), focus trap, and stage click zones
- Self-hosted fonts: Inter and JetBrains Mono (SIL OFL, see `assets/fonts/`)
- Full SEO: Open Graph, Twitter cards, JSON-LD, `hreflang`, `robots.txt`, `sitemap.xml`
- Custom 404 page, web manifest, favicons derived from the Aeolune emblem
- Mobile responsive navigation with hamburger toggle and scroll reveal animations

## Structure

```
index.html                 EN welcome page
de/index.html              DE welcome page
manga/index.html           EN chapter selection (25 cards)
de/manga/index.html        DE chapter selection
manga/read/index.html      EN chapter 1 reader
manga/read/2/index.html    EN chapter 2 reader
de/manga/read/index.html   DE chapter 1 reader
de/manga/read/2/index.html DE chapter 2 reader
404.html                   Custom 404 page
admin/index.html           Admin panel (login + dashboard)
assets/css/style.css       Main stylesheet
assets/css/admin.css       Admin stylesheet
assets/js/early.js         Anti-flash theme script (loaded in head)
assets/js/main.js          Site behaviour (nav, reveal, reader, ...)
assets/js/admin.js         Admin panel behaviour
assets/fonts/              Self-hosted woff2 fonts + OFL licenses
assets/img/                Logo, favicons, covers, placeholder pages
api/                       Vercel serverless functions (optional)
lib/vutils.js              Shared helpers for the API functions
```

## Deployment (Vercel)

The core site is fully static and deploys with zero configuration:

1. Import the repository in Vercel.
2. Choose the **Other** preset (no build command, output directory: the repository root).
3. Deploy. No `package.json` build step is required for the static site.

### Environment variables (admin API)

Set these in the Vercel project to enable the admin panel and API:

| Variable | Purpose |
| --- | --- |
| `ADMIN_PASSWORD` | Password for the admin login |
| `SESSION_SECRET` | HMAC signing key for session cookies |
| `KV_REST_API_URL` | Upstash **REST** endpoint, `https://...upstash.io` (chapter/page metadata). An https value in `KV_URL`/`REDIS_URL` is also accepted; the `rediss://` connection string is *not* usable here |
| `KV_REST_API_TOKEN` | Upstash Redis REST token |
| `BLOB_READ_WRITE_TOKEN` | Vercel Blob token (page image storage) |

The `api/` folder contains the serverless functions (login/logout/session, chapter CRUD, page upload with PNG to JPG + WebP conversion, and the public chapter endpoints). The admin panel at `/admin/` works against them. Without the environment variables the static site still deploys and works; the admin endpoints respond with a clear configuration error.

### Admin login troubleshooting

- `"Incorrect password. Please try again."` - the typed password does not match `ADMIN_PASSWORD`.
- `"ADMIN_PASSWORD is not configured..."` - the variable is missing or the deployment predates adding it.
- `"Login accepted, but your browser did not store the session cookie..."` - your browser is blocking cookies for the site (private window, strict privacy settings, or the page embedded in another site). Allow cookies and retry.
- Quick check: open `/api/admin/session` directly - a working deployment returns `{"authenticated":false}` (or `true` while logged in).

### Admin edits go live on the site

The public pages fetch `/api/chapters` on load (the API is `no-store`, so results are always fresh):

- **Chapter selection** (`/manga/`, `/de/manga/`): published chapters of that language fill the 25-card grid in order - title, link, and "coming soon." states all follow the admin data. Cards 1 and 2 link to the existing reader pages; higher orders link to `/manga/read/N/` (create that page when you publish chapter N).
- **Reader pages** (`/manga/read/`, `/manga/read/2/`, DE variants): title, lead, reader title, badges (page count counts spreads as two pages) and - once you upload pages - the gallery tiles and the reader itself all come from the stored chapter.
- **Unpublished chapter**: the reader page shows a "not available" notice instead of the hero.
- No uploads yet? The placeholder gallery stays as-is. If the API is unreachable, the static markup simply remains.

## Manga page images

No artwork ships with the repository - the pages you see are generated placeholders. Real pages can be added in two ways:

1. **Admin panel:** upload PNGs at `/admin/`. They are converted to JPG + WebP, stored in Vercel Blob, and listed per chapter. Files up to 30 MB each are supported: anything over Vercel's ~4.5 MB per-request cap is sent in 4 MB chunks and reassembled server-side through temporary blobs, so the original bytes arrive unchanged (no client-side recompression).
2. **Manually:** drop image files into
   - `assets/img/manga/en/` - English pages (`page-01.jpg`, `page-02.jpg`, ...)
   - `assets/img/manga/de/` - German pages (`page-01.jpg`, `page-02.jpg`, ...)

   The reader pages reference these paths directly, so new files appear without code changes. Chapter 1 currently references `page-01.jpg` to `page-18.jpg`, chapter 2 references `page-21.jpg` to `page-35.jpg` (double-page spreads are marked in the page grid).

## Local preview

Any static file server works:

```bash
npx serve .
# or
python3 -m http.server 8000
```

## Licenses

- Site code: see repository license.
- Fonts: Inter and JetBrains Mono are licensed under the SIL Open Font License 1.1 (`assets/fonts/*-LICENSE.txt`).
- Logo: Aeolune emblem, all rights reserved by the project owner.
