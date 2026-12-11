# KiteLearn learner email engagement — deployment notes

## What is included

- Optional learning-email consent on the registration form (unchecked by default).
- Existing accounts remain opted out until they explicitly enable the preference.
- Authenticated `GET/POST /api/email-preferences` endpoints.
- Per-email unsubscribe links at `/email-preferences.html?token=...`.
- A Cloudflare Worker scheduled job that sends:
  - One educational concept email per week to learners with recent learning activity.
  - A re-engagement email after 7, 14 and 30 days without learning activity.
- A conservative cap of 20 engagement emails per UTC day. This reserves most of Resend's 100/day free-plan allowance for verification and password-recovery messages.
- D1 delivery log and unsubscribe-token hashes. Raw unsubscribe tokens are not stored.

## Required deployment configuration

The existing Worker must already have these bindings/variables:

- `DB`: the existing KiteLearn D1 database.
- `ASSETS`: the static asset binding used by the current Worker.
- `RESEND_API_KEY`: existing Resend API key (Worker secret).
- `APP_BASE_URL`: `https://kitelearn.in` (Worker variable).

The email sender is kept consistent with the existing authentication emails:
`KiteLearn <accounts@mail.kitelearn.in>`.

## Deployment sequence

1. Back up the production D1 database.
2. Apply migration `0007_email_engagement.sql` to the production database using the same Wrangler environment used for the existing Worker.
3. Deploy the updated static assets and `_worker.js`.
4. Confirm the daily cron trigger is present in the production Worker. It is configured for `30 3 * * *` UTC (9:00 AM India Standard Time).
5. Test registration with the learning-email checkbox unchecked and checked. Only the checked account should be enrolled.
6. Test `/email-preferences.html` while signed in, enable and disable the preference, and verify the D1 `users.email_learning_opt_in` value.
7. Use a test account that has opted in and has lesson activity to verify one weekly insight email. Test the unsubscribe link and confirm the account is opted out.
8. Verify an opted-out account receives no engagement emails. Registration verification and password-reset emails must continue to work independently.

## Operational safeguards

- Do not enable Resend pay-as-you-go for this rollout.
- The scheduler sends at most 20 engagement messages per UTC day. Authentication emails share the same Resend daily quota, so monitor Resend Usage during rollout.
- The scheduler sends only to active, email-verified student accounts with explicit consent.
- Educational messages are evergreen learning content, not market predictions or stock recommendations.
- Re-engagement emails are limited to one message at each 7/14/30-day inactivity milestone, with at least seven days between any two engagement messages.
- If the cron is not enabled in the production Worker, no scheduled engagement messages will be sent.

## Important rollout note

The scheduled job should initially be deployed with a small number of opted-in test accounts. Confirm sender-domain verification, delivery, unsubscribe handling and D1 logs before encouraging wider opt-in.
