# Booking system

Reviewed 2026-12-15. All behavior below is covered by Playwright tests (Formspree always mocked) except live email delivery.

## How it works

- **CTAs:** every "Book…" link reads one config. General CTAs use `{{ booking.attrs | safe }}`; service-specific ones use `{{ booking.attrsFor({ type: "Commercial" }) | safe }}` (pricing cards: `type: "Portrait", package: "Full Session"` / `"Mini Session"`). Params and values are validated at build time against `config/booking-form.js`; a typo fails the build.
- **Destination:** `bookingUrl` in `src/_data/site.json` (or `BOOKING_URL` env). Empty → on-site `booking.html` (params appended). A real `https://` URL → all CTAs go there with `rel="external noopener noreferrer"` and the URL is never altered (no params). Invalid → build fails (`config/booking.js`).
- **Form** (`src/booking.njk`, `src/script.js`): posts via `fetch` to `formspreeEndpoint` (`site.json`, or `FORMSPREE_ENDPOINT` env; validated by `config/formspree.js`, a missing/placeholder value fails the build). Without JavaScript it falls back to a normal HTML POST to Formspree.
- **Prefill:** `?type=` and `?package=` only, matched case-insensitively against the select's own options; anything else is ignored. Never personal data. Visitors can change both. Package is optional.
- **Fields sent:** name, phone, email (optional, Formspree uses it as reply-to), shoot-type, package, location, possible-dates (free text, so no date validation), details, `_subject`, `_gotcha` (honeypot).
- **Dates:** free text by design ("August 20, 22 or 24"), so there is no date validation.

## Change the Formspree endpoint or booking provider

- Endpoint: edit `formspreeEndpoint` in `src/_data/site.json` to `https://formspree.io/f/<id>`.
- External provider: set `bookingUrl` to its https URL. The on-site form stays reachable at `/booking.html` but nothing links to it.

## How Miranda receives inquiries

Each submission is emailed by Formspree to the address on the Formspree account that owns the form (subject "New booking request from beautyofgreyy.com"). If the client gave an email, replying to that email reaches them; otherwise she calls the phone number. Submissions are also listed in the Formspree dashboard. This is an inquiry, not an appointment: the thank-you page and form both say availability is confirmed by Miranda.

## Manual acceptance test (live delivery, not yet done)

1. On the deployed site open `/pricing.html` and click "Book 1 Hour": confirm Portrait and Full Session are preselected.
2. Submit with a real name, a phone number, an email you can read, and a date. You should land on the thank-you page.
3. Confirm the email arrives in Miranda's inbox (check spam; Formspree may ask her to confirm the form on first use), shows every field, and that Reply goes to the email you entered.
4. Check the submission appears in the Formspree dashboard.
5. Record the date here and tick T14 in the roadmap.

## Diagnosis log

- 2026-12-15: the live form action is the real endpoint; CORS allows `https://beautyofgreyy.com`; an empty POST returns 400 with a JSON `errors` array (shown to visitors as "Please check your details: …"); one labelled test submission returned `200 {"ok":true}`. The generic "Something went wrong…" message only appears for a network failure or a non-JSON/error-less response. If it recurs, check the browser Network tab for the `formspree.io/f/…` request status and body.
- Formspree must have the form's email confirmed/activated by Miranda (first submission triggers a confirmation email to the account address). Until then submissions may sit in the dashboard without being forwarded.

## Privacy

Personal data is never put in URLs or logged by the site (no analytics, no storage). The form note names Formspree and links its privacy policy; the site makes no retention or compliance claims.
