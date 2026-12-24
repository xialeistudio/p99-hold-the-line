---
name: deploy
description: Build and deploy the P99 web version to Cloudflare Pages (p99.ddhigh.com), including first-time project setup. Use when the user asks to deploy, publish, release or 上线 the web version, or to set up Cloudflare Pages / the custom domain.
---

# Deploy to Cloudflare Pages

Production deploys are public. **Confirm with the user before every production deploy.** Preview deploys can be done when the user asks for a preview.

## Before deploying

1. Run typecheck, tests and the production build (check `package.json` for the script names). Stop and report if anything fails.
2. Check the build output (Vite default `dist/`) exists and contains `index.html`.
3. Summarize what changed since the last deploy (git log) so the user knows what will go live.

## Deploy

Use wrangler through `pnpm dlx` (it is not installed globally):

```sh
pnpm dlx wrangler pages deploy dist --project-name p99-hold-the-line --branch main        # production
pnpm dlx wrangler pages deploy dist --project-name p99-hold-the-line --branch preview     # preview
```

If wrangler is not logged in, ask the user to run `! pnpm dlx wrangler login` themselves.

## First-time setup (done on 2026-12-24; steps 1-3)

1. Create the project: `pnpm dlx wrangler pages project create p99-hold-the-line --production-branch main --force` (without `--force`, recent wrangler versions create a Worker instead; later deploys do not need it).
2. Deploy once (above), then confirm the `*.pages.dev` URL works.
3. Custom domain `p99.ddhigh.com`: the `ddhigh.com` zone is already on Cloudflare. Adding a custom domain is done in the Cloudflare dashboard (Workers & Pages → p99-hold-the-line → Custom domains → Set up a custom domain). Walk the user through it; don't guess API calls.
4. Enable Cloudflare Web Analytics for the Pages project (dashboard → the project → Metrics/Web Analytics) to track popularity.

## After deploying

Open the deployed URL and check: page loads, a level starts, no console errors. Report the URL and the deployment id to the user.
