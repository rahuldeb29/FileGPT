# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Everyone with a file problem: students, office staff and home users who want one job done fast, often on a phone. Developers who connect an assistant through MCP are a secondary audience.

## Product Purpose

FileGPT merges, splits, converts, compresses, edits and protects PDFs, Office files, images, media, archives and data. A person can pick a tool, or drop files and type what they want in plain words. Success is a correct, validated file downloaded without an account.

## Positioning

The browser does the work. Files are not uploaded and there is no server-side processing, and a typed request becomes a checked plan that runs on the person's own device.

## Operating Context

One-off tasks on phones and laptops, usually started from a file already on the device. Results must be downloaded before the tab closes. The optional MCP server works on a dedicated local folder.

## Capabilities and Constraints

- Tools come from two operation registries. The catalogue, search, suggestions and MCP manifest are generated from them.
- Planned tools say "Coming soon" and are never links.
- Next.js 16, React, Tailwind 4. Browser tests rely on labels and test ids.
- The page must work offline from third-party hosts: no remote fonts, scripts or images.

## Brand Commitments

- The FileGPT name and the existing logo stay as they are (confirmed 2026-12-23).
- The redesign changes the look and keeps every workflow, label and step (confirmed 2026-12-23).

## Evidence on Hand

Working tools and synthetic fixtures in `tests/fixtures`. There are no testimonials, customer names, usage numbers or press, and none may be invented.

## Product Principles

1. Real processing only: every number shown comes from a measurement.
2. A half-understood request asks; it never runs.
3. The file comes first, the tool second.
4. Originals are never changed.

## Accessibility & Inclusion

Target WCAG AA contrast in light and dark, full keyboard use, visible focus, touch targets for phones, and reduced motion.
