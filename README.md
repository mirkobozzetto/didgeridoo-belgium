# didgeridoo.top - Didgeridoo & Aboriginal Culture in Belgium

Community website: a signup landing page (Brevo + WhatsApp group) and a
participative agenda of didgeridoo events (workshops, concerts,
festivals, meetups) proposed by organizers and moderated by the admin.

Live at **https://didgeridoo.top**, deployed with Dokploy.

- **Frontend**: Astro (static) + Tailwind CSS v4 - `web/`
- **Backend**: Hono on Bun - `server/`
- **Data**: PocketBase (organizer accounts, events, uploads, inline
  editor images)
- **Emails**: Brevo (contact list + newsletter campaigns) and PocketBase
  SMTP (account verification + password reset)
- **Deployment**: Docker Compose (app + PocketBase + backup) on Dokploy

## Architecture

```
Browser ──▶ Astro (static)                ┐
POST /api/subscribe (Brevo)               ├─ Hono/Bun (port 3000)
/api/newsletter/* (preview + send)        │
/evenements/<slug> (OG) + <slug>.ics      │
/pb/* ── proxy ──▶ PocketBase (8090)      ┘
```

One public port (3000). PocketBase is never exposed directly: the
browser goes through the same-origin `/pb/*` proxy (zero CORS). The
PocketBase admin UI (`/_/`) is blocked by the proxy and reachable only
through an SSH tunnel.

## Features

- **Landing**: email signup -> Brevo + WhatsApp QR/link, "upcoming
  events" section.
- **Public calendar** `/calendrier`: upcoming published events, category
  filters, stable event URLs with Open Graph (rich WhatsApp cards),
  sharing and ICS export.
- **Organizer area**: account (`/connexion`) with mandatory email
  verification, event proposal (`/proposer`, multiple dates with a
  15-minute Cally picker, rich text editor, poster upload), tracking and
  fixes (`/mes-propositions`), password reset (`/reinitialiser`).
- **Admin** (PocketBase superuser): moderation (`/admin`,
  approve/reject with a required reason), newsletter
  (`/admin/newsletter`, rich-text intro + event blocks + preview + a
  single-recipient test send before the campaign goes to the list).
- Single login: an identity present in both `users` and `_superusers`
  wears both hats (Admin badge).

### Rich text editor

Event and annonce descriptions use a TipTap-based editor
(`web/src/lib/rich-text-editor.ts` + `components/proposer/RichTextEditor.astro`),
skinned to the design system and shared by both forms:

- Headings, bold/italic, a curated text-color and highlight palette,
  alignment, bullet/numbered lists, quote, code, special characters, and
  links that open in a new tab (`rel="noopener nofollow"`).
- Inline **image upload** via button, paste, or drag-and-drop. Images are
  resized and re-encoded to WebP client-side (max 1280px, ~100-250 KB) and
  stored in the auth-gated `editor_images` collection
  (`pb_migrations/1784580000_*.js`). Max 6 images per description.
- Edit / Preview toggle renders the exact published output; the editor and
  every display surface share the single `.rich-text` stylesheet.
- HTML is sanitized on every render (`web/src/lib/sanitize.ts`, an
  allowlist limited to the curated colors and to same-origin images). This
  is the primary XSS defense: PocketBase's `editor` field is not sanitized
  server-side, so `pb_hooks/{events,annonces}.pb.js` additionally reject
  executable tags on write.
- Poster and photo file inputs show a thumbnail preview with a remove
  button (`web/src/lib/file-preview.ts`).

The same editor writes the **newsletter intro** (`variant="email"`, which
only drops the code block). Since email clients ignore stylesheets,
`server/src/rich-text-email.ts` re-emits that HTML with inline styles using
Bun's native `HTMLRewriter` — a real parser, no added dependency. It keeps a
strict allowlist, rewrites relative image URLs to absolute ones (a relative
`src` is invisible in an email) and pins their width, and never drops text:
tags outside the allowlist are unwrapped, only executable ones are removed
with their content. Plain-text intros (the cron reminder and monthly digest)
keep their previous rendering — the format is passed explicitly by the
caller, never guessed.

### Layout width

`PageShell` wraps the nav and the page content in a **single** container, so
they cannot drift apart. The canonical width lives in one place
(`SITE_WIDTH` in `web/src/layouts/PageShell.astro`); a page passes `width`
only when it deliberately differs (narrow centered auth screens, legal
prose). Note that `AccountNav` switches to the burger menu below a 42rem
container, so a page carrying the nav should not go narrower than that.

## Account security

- Signup requires **email verification**: PocketBase only authenticates
  users with `verified = true` (`pb_migrations/1784530000_*.js`). The
  verification email links to `/verifier-email?token=...`.
- **Password reset** is self-service: "Mot de passe oublié ?" on
  `/connexion` emails a link to `/reinitialiser?token=...`.
- Emails are sent by PocketBase through SMTP (Brevo relay), configured
  at boot from environment variables (`pb_hooks/smtp.pb.js`). Without
  `SMTP_PASSWORD`, PocketBase email sending stays disabled.
- The signup form has a honeypot; events go through manual moderation
  before being published.

## Run locally

```bash
cp .env.example .env      # fill in the values
make dev                  # site: http://localhost:3000
                          # PocketBase admin: http://localhost:8090/_/
make logs                 # follow logs
make stop                 # stop everything
```

First run: create the PocketBase superuser (this is the site admin). Put the
local credentials in `.env` as `ADMIN_LOCAL_EMAIL` / `ADMIN_LOCAL_PASSWORD`
(`.env` is gitignored — never commit them), then:

```bash
docker compose -f docker-compose.dev.yml exec pocketbase \
  /pb/pocketbase superuser upsert "$ADMIN_LOCAL_EMAIL" "$ADMIN_LOCAL_PASSWORD"
```

The same command resets the password of an existing superuser. Log in at
http://localhost:3000/admin. `NEWSLETTER_TEST_EMAIL` is the address you use
for the newsletter's test send.

**Never read `pb_data/*.db` with a host `sqlite3` while the container is
running**: PocketBase holds it in WAL mode and Docker's file sharing does not
carry the locks, which yields `disk I/O error (522)` until PocketBase is
restarted. Query the REST API instead.

The schema (collections, access rules, hooks) is versioned in
`pb_migrations/` and `pb_hooks/` and applied automatically when
PocketBase starts.

### Frontend-only dev (hot reload)

```bash
cd web && bun install && bun run dev     # http://localhost:4321
# web/.env: PUBLIC_API_BASE=http://localhost:3000
```

### Test the production compose locally

The production compose publishes no port (Traefik routes on the
server). To try it on your machine, add the local overlay:

```bash
docker compose -f docker-compose.yml -f docker-compose.local.yml up -d --build
curl http://localhost:3000/api/health    # -> {"ok":true}
```

## Quality

```bash
make format    # Prettier (80 cols, Astro plugin) on web + server
make check     # astro check (web) + tsc --noEmit (server)
```

A `pre-commit` git hook (see `.githooks/`) formats staged files.
Enable it with:

```bash
git config core.hooksPath .githooks
```

## Environment variables

| Variable              | Purpose                                            |
| --------------------- | -------------------------------------------------- |
| `BREVO_API_KEY`       | Brevo API v3 key (newsletter + contact list)       |
| `BREVO_LIST_ID`       | Target Brevo contact list ID                       |
| `BREVO_SENDER_EMAIL`  | Newsletter campaign sender (verified in Brevo)     |
| `BREVO_SENDER_NAME`   | Campaign sender name                               |
| `WHATSAPP_INVITE_URL` | WhatsApp group invite link                         |
| `POCKETBASE_URL`      | Internal PocketBase URL (compose service)          |
| `PUBLIC_API_BASE`     | (frontend build) empty = same origin, else API URL |
| `APP_URL`             | Public site URL used in PocketBase emails          |
| `SMTP_HOST`           | SMTP relay host (default `smtp-relay.brevo.com`)   |
| `SMTP_PORT`           | SMTP port (default 587)                            |
| `SMTP_USERNAME`       | Brevo SMTP login                                   |
| `SMTP_PASSWORD`       | Brevo SMTP key - empty = PocketBase emails off     |
| `SMTP_SENDER`         | Sender of verification/reset emails                |

## Deployment

Pushing to the `development` branch auto-deploys to production through
Dokploy (Traefik + Let's Encrypt). Data lives in named Docker volumes
(`pb_data`, `pb_backups`) and survives every redeploy.

Backups run on two layers: a daily local tar of `pb_data` (14-day
retention) and a nightly PocketBase backup pushed to an S3-compatible
offsite bucket (configured in the PocketBase admin, Settings > Backups).

The detailed operations guide (server access, DNS, incident recovery)
is kept outside this public repository.

## GDPR

- Explicit consent checkbox in the signup form.
- Member emails are never exposed by the API (PocketBase rules).
- Unsubscribe is handled by Brevo inside campaigns.
- Account creation requires email verification (no spam accounts).
- Recommended next: Brevo double opt-in for the newsletter list +
  privacy policy page (tracked in issues #6 and #7).
