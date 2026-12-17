---
name: brand
description: Beautyofgreyy Photography brand identity, voice, business facts and conversion priorities. Load before writing or editing site copy, designing or restyling pages, changing pricing/booking content, or adding SEO metadata.
user-invocable: false
---

# Beautyofgreyy brand

## Identity

- **Business**: Beautyofgreyy Photography — photographer **Miranda Grey Yax**. Domain `beautyofgreyy.com`.
- **Name meaning** (keep accurate): "Grey" is her middle name; the second "y" nods to her last name, Yax. Logo is a yin-yang.
- **Core idea / tagline**: "Beauty in the in-between." Life isn't black and white — the beauty is in the grey.
- **Services**: portrait (individuals/pairs), couples, lifestyle, graduation, creative, events, and commercial (restaurants, cafés, retail, small businesses, brands; product imagery).

## Facts: source of truth

Prices, package contents, turnaround times and travel-fee policy live **only** in `src/pricing.njk` and `src/commercial.njk` (moving to `src/_data/` in roadmap T2). Read them there; never invent, round or "improve" numbers, and change them only when the user gives new figures. Bio facts live in `src/about.njk`.

## Voice

First person from Miranda, warm, personal, unpretentious and reassuring ("You do not need to arrive knowing exactly how to pose"). Short sentences. No corporate jargon, hype, or stock-photography clichés. Commercial copy is a bit more practical and process-focused but still personal.

## Visual identity (refined 2026-12-17; details in `docs/design.md`)

- One warm paper ground on every page (the Pricing and Booking look), ink text, hairlines, no accent hue. Restrained type, generous margins, and the photographs as the focal point; nothing decorative or oversized.
- Type: Brygada 1918 (serif, self-hosted) for everything Miranda says; Schibsted Grotesk for facts and wayfinding. Sentence case, no eyebrows above headings, no all-caps labels.
- Photography first: photos are never cropped on gallery pages; boxed slots crop around the centre.
- Keep it calm, warm, tonal and photo-led: grey as a concept, not dull grey UI. Ask before changing the name, tagline or logo concept.

## Conversion priorities

1. Every page offers a clear path to `booking.html`: "Book Now" in the nav, the footer's one booking invitation, and service-specific buttons where a choice is made (pricing). Don't add per-section CTA bands.
2. Show starting prices early (portraits from the mini session price, commercial hourly rate) to pre-qualify visitors.
3. Photos sell the work: large, fast-loading, real images with descriptive `alt` text.
4. Keep the booking form short; required fields: name, phone, possible dates (the shoot type was removed by the user on 2026-12-17; the optional message carries it).
5. Reassure: what to expect, turnaround times, friendly tone.
