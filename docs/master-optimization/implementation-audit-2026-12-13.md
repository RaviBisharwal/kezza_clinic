# Kezza Website Optimization Audit and Implementation

**Date:** 13 December 2026
**Workspace:** `/private/tmp/kezza_clinic_push_work`
**Branch:** `codex/website-optimization-2026-12-13`
**Release status:** Feature branch only; no production deployment.

## Change safety

The original working copy had no Git metadata. Changes were merged into a fresh clone of `origin/main` while preserving remote-only files. No production files or external business profiles were changed.

## Implemented locally

### Search and page inventory

- The branch static audit finds 120 HTML pages, of which 84 are indexable. The sitemap has the same 84 canonical URLs.
- Replaced the stale keyword map with an 84-row sitemap-backed candidate map at `docs/kezza-seo-page-map.csv`; copied the same map to `frontend/kezza-seo-page-map.csv`.
- Added `tools/seo/build_page_keyword_map.py` so the map can be regenerated from the current sitemap, canonical, title, H1, and headings. Search volume, keyword difficulty, and current rank are explicitly marked unavailable because no authorized keyword or Search Console data is connected.
- Fixed the only baseline SEO warning: the appointment page's 162-character description is now a shorter request-focused description.
- Marked the photo-assessment status page `noindex`, removed it from the sitemap and LLM index, and removed public internal links to the paused service. The build metadata now also treats that page as noindex.

### Photo assessment and AI entry points

- Replaced the photo scanner page with a status notice and clinic contact actions. The page no longer loads the camera, scanner, or popup bundles.
- Removed the sitewide scanner auto-popup and click interception. Scanner links and floating actions now lead to consultation or service-status information; the chatbot no longer starts camera capture or advertises photo analysis.
- Added fail-closed 503 responses for `/api/chat` and `/api/analyze-photo`. `/api/health` reports both routes paused. The chatbot's scripted clinic-information and booking fallback remains available.
- Updated first-party content that promoted the scanner as a free assessment, and changed the local privacy section to state that photo analysis is paused. The privacy notice remains a local draft pending clinic and legal review.

Google's current [Gemini API terms](https://aistudio.google.com/docs/terms) restrict clinical advice and healthcare decision use. The Gemini endpoints stay paused until Kezza has a provider and workflow whose terms support the intended use, plus an approved privacy and clinical review.

### Supporting planning artifacts

The existing [search and growth research](search-growth-research.md) and [editorial calendar](editorial-calendar.md) contain query clusters, competitor notes, draft profile/backlink opportunities, and article briefs. No directory profile was edited and no outreach was sent.

## Verification results

- `npm test` — passed. The reference-page check found valid JSON-LD and all 17 referenced images with required attributes/assets; SEO checked 120 pages (84 indexable) and 84 sitemap URLs; strict pSEO audit reported 0 critical issues, 0 warnings, 0 claim-wording issues, and 2 existing notes.
- JavaScript syntax checks — passed for the edited server, chatbot, quick-actions, and scanner-launch sources and bundles. A mocked Apps Script check confirmed the calendar worker is disabled, its trigger cleanup is scoped to `syncLeadCalendar`, and only worker-created upcoming events are updated.
- `npm audit --omit=dev --offline` — 0 vulnerabilities reported in the locally available audit data.
- Keyword map and sitemap — 84 URLs each, with no duplicate map URLs; the paused scanner page is absent from both.

The reference-page checker also reports 1,554 body words against its 800–1,200-word target. I left that clinical page intact pending editorial review. No desktop/mobile browser pass, Lighthouse/PageSpeed run, or live hosting-header check was completed, so there are no measured performance gains or live security-header claims in this report.

## Outstanding review and access

1. **Medical and reputation claims:** the existing `docs/kezza-medical-claims-register.csv` contains 38 entries, several marked unverified or requiring owner/clinician confirmation. The current public [homepage](https://www.kezza.co.in/) still advertises outcome, volume, satisfaction, and review figures (including 15,000+ procedures and 99% graft viability) that were not substantiated in this audit. The public site and this feature branch differ; this branch does not change the live claims.
2. **Privacy and clinical workflow:** clinic/legal review is needed for the full privacy notice, retention schedule, appointment intake disclosure, and any replacement for the paused photo and Gemini features.
3. **Search and analytics evidence:** Search Console, GA4, and an authorized keyword dataset were not connected. Actual positions, conversions, query volumes, and post-change outcomes cannot be reported.
4. **Profiles and outreach:** Google/Apple/Bing Business Profile credentials were not connected. Profile edits, directory submissions, backlink publication, and contact with third parties remain undone.
5. **Performance and hosting:** Lighthouse/PageSpeed measurements, mobile/desktop visual QA, image byte budgets, CDN behavior, and production security headers require an accessible staging/live environment. No such measurements were fabricated.
6. **Calendar sync:** the repository worker is disabled. The separate Apps Script project has not been updated or run; after applying the pushed source, run `disableLeadCalendarSync` once to remove its trigger and the old guest from upcoming worker-created events.
7. **Release:** production is unchanged. The production site should only be updated after the claim register, privacy disclosure, provider workflow, Apps Script sync, and release checklist have been reviewed.
