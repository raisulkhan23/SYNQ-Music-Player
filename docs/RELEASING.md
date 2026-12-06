# Releasing SYNQ

There is one source of truth, one release process and one deploy target.

| Repository | Role | Production branch | Deploys |
| --- | --- | --- | --- |
| `raisulkhan23/synqmusic` | Canonical. All code, all tags, all releases. | `restoration/stash-features` | Cloudflare Pages project `synqmusic` |
| `raisulkhan23/SYNQ-Music-Player` | Read-only mirror of the canonical tree. Never edit it by hand. | `main` | Nothing |

## What a release is

1. Land the work on `restoration/stash-features` in the canonical repository and push.
2. Cloudflare Pages builds that push and publishes `https://synqmusic.pages.dev`. This is the only site deploy.
3. To ship installers, bump the version, push a `v*` tag, and let `.github/workflows/release.yml` run in the canonical repository. It builds the Windows installer and the Android APK and attaches them to the GitHub release. Tags live in the canonical repository only, so one workflow owns the release assets.

The Android job requires the release keystore and has no debug fallback: with a signing secret missing it fails before building, and nothing is attached. `scripts/verify-android-apk.mjs` then checks the artifact itself (signature scheme, signer certificate, package, version, no debuggable manifest) before any release-facing filename exists, and the publishing job runs the same verifier over the downloaded assets again.

Nothing is deployed from the mirror, and nothing is released from the mirror.

## The mirror

`SYNQ-Music-Player` exists so the code can be read on a repository people already follow. It is not a second project:

- `.github/workflows/mirror.yml` in the mirror clones the canonical `restoration/stash-features` branch and copies its tracked tree into the mirror's `main`.
- It runs hourly (`cron: '17 * * * *'`) and on demand from the Actions tab (`Mirror from canonical` -> `Run workflow`). Run it by hand when you want a push reflected immediately.
- It needs no secrets. The mirror repository is public, so the job clones it anonymously and pushes with the workflow's own `GITHUB_TOKEN`.
- A sync only commits when the tree actually differs, and the commit message names the canonical commit it came from.

The mirror keeps its own `.github/` directory, and only that directory. The sync skips `.github/` in both directions, which is deliberate: it is what stops the mirror from ever growing its own release or deploy workflow again. Everything else in the mirror is overwritten on the next sync.

Files that are never mirrored, whatever the canonical repo tracks:

- `.env` files other than `.env.example` and `.env.android`
- `keystore.properties`, `local.properties`, `*.jks`, `*.keystore`, `*.p12`, `*.pem`, `*.key`
- `.git/` and `node_modules/`

### Running a sync by hand

From a clone of the mirror, with the canonical repository reachable:

```bash
node .github/sync-mirror.mjs --dry-run     # report what would change, exit
node .github/sync-mirror.mjs               # apply, commit and push
node .github/sync-mirror.mjs --no-push     # apply and commit, do not push
node .github/sync-mirror.mjs --source D:/synqmusic/synqmusic --branch restoration/stash-features
```

`--source` takes a local path as well as a URL, which is how to check a sync before pushing the canonical branch.

## What changed, and why

Before this, both repositories carried copies of `pages.yml` and `release.yml`. Every tag built two releases, and whichever finished last overwrote the other's APK, which is how a debug-signed CI build replaced the signed release APK. Both Pages projects also built on every push, so every change was published twice.

The consolidation removed the duplication rather than de-duplicating it:

- `.github/workflows/pages.yml` is gone from the canonical repository. Cloudflare Pages already builds from the connected repository, so the GitHub Pages workflow was a second, unused site.
- The mirror carries no workflows except `mirror.yml`, so it cannot build, deploy or publish anything.
- The Cloudflare Pages project `synq-music-player` is still connected to the mirror repository, so a synced commit rebuilds the same tree there as well. Turning that off is one dashboard step in Cloudflare: `Workers & Pages` -> `synq-music-player` -> `Settings` -> `Builds & deployments` -> disable automatic production deployments. The connected API key can read Pages projects but not change them, which is why this is not already done.

`https://synq-music-player.pages.dev` and the two `*.github.io` Pages sites are left online but frozen. Until the `synq-music-player` project is deleted, its origin stays in the trusted origin list in `src/convex/auth.ts`, because sign-in on that deployment would otherwise be refused.

## Version hygiene

- The version is bumped in `package.json` and `package-lock.json`, and mirrored into `CHANGELOG.md` and the landing page's What's New cards.
- Installer assets keep the version in the file name (`SYNQ-Setup-<version>.exe`, `synq-android-<version>.apk`) and are attached beside stable aliases (`synq-windows-setup.exe`, `synq-android.apk`) so `releases/latest/download/...` keeps working.
- Committed copies in `public/installers/` are what the site serves; replace them in the same commit that bumps the version.
