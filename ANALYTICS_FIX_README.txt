KITELEARN ANALYTICS FIX PATCH
Prepared from the uploaded kitelearn-dev source archive.

REPLACE the files in this patch at the same relative paths in your repository.
Do not replace your entire project with this patch archive.

Changes:
1. js/analytics.js
   - Keeps the existing GA4 measurement ID and opt-in-only loading behavior.
   - Creates the same analytics consent choice on public pages that did not previously have the banner.
   - Binds consent buttons once and uses the existing localStorage preference.
2. js/app.js
   - Prevents the first_lesson_started one-time flag from being set before analytics consent.
3. privacy.html
   - Makes the privacy preference buttons call the shared analytics consent API so enabling analytics loads GA4 immediately.
4. Public HTML pages under learn/, glossary/, calculators/, references/, plus about.html, terms.html, privacy.html and 404.html
   - Loads the shared /js/analytics.js implementation.

Not changed:
- Google Ads campaign settings, budget, keywords or bidding.
- GA4 measurement ID or conversion configuration.
- Authentication/admin pages and email scheduler/worker files.

Validation performed:
- node --check js/analytics.js: passed
- node --check js/app.js: passed
- All HTML pages under learn/, glossary/, calculators/ and references/ include /js/analytics.js.

Deployment:
- Merge/replace these files in the working tree.
- Review git diff before committing.
- Deploy the site as usual.
- Test consent on homepage, glossary, calculator and lesson pages.
- After consent, verify page_view events in GA4 Realtime.
- A genuine Google Ads click is still required to validate paid campaign attribution; the dummy gclid=test123 test does not prove attribution.
