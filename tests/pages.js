import { inArtifact } from "./helpers/artifact.js";

// Single source of truth for the site's pages. Add new pages here.
export const allPages = [
  {
    path: "/index.html",
    title: "Beautyofgreyy Photography",
    nav: "index.html",
  },
  { path: "/about.html", title: "About", nav: "about.html" },
  { path: "/pricing.html", title: "Pricing", nav: "pricing.html" },
  { path: "/portfolio.html", title: "Portfolio", nav: "portfolio.html" },
  // Gallery pages: one per non-empty gallery (local builds use placeholders).
  {
    path: "/portfolio-portraits.html",
    title: "Portraits",
    nav: "portfolio.html",
  },
  {
    path: "/portfolio-couples.html",
    title: "Couples",
    nav: "portfolio.html",
  },
  {
    path: "/portfolio-lifestyle.html",
    title: "Lifestyle",
    nav: "portfolio.html",
  },
  {
    path: "/portfolio-graduation.html",
    title: "Graduation",
    nav: "portfolio.html",
  },
  {
    path: "/portfolio-creative.html",
    title: "Creative",
    nav: "portfolio.html",
  },
  {
    path: "/portfolio-events.html",
    title: "Events",
    nav: "portfolio.html",
  },
  { path: "/booking.html", title: "Book a Session", nav: "booking.html" },
  {
    path: "/thank-you.html",
    title: "Thank You",
    nav: null,
    footer: false,
    noindex: true,
  },
];

/**
 * The pages the site under test has. Only gallery pages may be absent, and only
 * from an artifact built from WordPress, where an empty gallery has no page.
 */
export const pages = allPages.filter(
  (p) => !p.path.startsWith("/portfolio-") || inArtifact(p.path),
);

/** A gallery page that exists: Portraits, or the first one with photos. */
export const galleryPath =
  pages.find((p) => p.path.startsWith("/portfolio-"))?.path ?? "";

// Formspree is an external service; tests must never hit it for real.
export const FORMSPREE = /https:\/\/formspree\.io\/.*/;
