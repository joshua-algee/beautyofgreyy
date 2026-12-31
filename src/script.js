/* =========================================
   MOBILE NAVIGATION
========================================= */

const navToggle = document.querySelector(".nav-toggle");
const navLinks = document.querySelector(".nav-links");
// The toggle always reads "Menu": its open state is aria-expanded (and its
// style), so the visible text and the accessible name never disagree.

if (navToggle && navLinks) {
  let closing;

  /* Closing fades the menu out (style.css .closing) and only then lets it
     go; a timer, not transitionend, so it always ends. A resize across the
     breakpoint is no closing, so it never fades. */
  const closeMenu = () => {
    if (!navLinks.classList.contains("open")) return;
    navLinks.classList.replace("open", "closing");
    navToggle.setAttribute("aria-expanded", "false");
    const fade = getComputedStyle(navLinks).transitionDuration;
    clearTimeout(closing);
    closing = setTimeout(
      () => navLinks.classList.remove("closing"),
      parseFloat(fade) * (fade.endsWith("ms") ? 1 : 1000),
    );
  };

  navToggle.addEventListener("click", () => {
    if (navLinks.classList.contains("open")) {
      closeMenu();
      return;
    }
    clearTimeout(closing);
    navLinks.classList.remove("closing");
    navLinks.classList.add("open");
    navToggle.setAttribute("aria-expanded", "true");
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !navLinks.classList.contains("open")) return;

    closeMenu();

    navToggle.focus();
  });

  const links = navLinks.querySelectorAll("a");

  links.forEach((link) => {
    link.addEventListener("click", closeMenu);
  });
}

/* =========================================
   BOOKING FORM
========================================= */

const bookingForm = document.querySelector("#booking-form");
const submitButton = document.querySelector("#submit-button");
const formStatus = document.querySelector("#form-status");

const GENERIC_ERROR =
  "Something went wrong while sending your request. Please try again.";

/** @param {string} message @param {boolean} isError */
function setStatus(message, isError) {
  formStatus.textContent = message;
  formStatus.classList.toggle("error", isError);
  // Errors interrupt screen readers; progress updates stay polite.
  formStatus.setAttribute("role", isError ? "alert" : "status");
}

/** Turns a Formspree error response into a short visitor-facing message. */
async function errorMessage(response) {
  try {
    const { errors } = await response.json();
    const messages = (errors || []).map((e) => e.message).filter(Boolean);
    if (messages.length) {
      return `Please check your details: ${messages.join(", ")}.`;
    }
  } catch {
    /* Not JSON: fall through to the generic message. */
  }
  return GENERIC_ERROR;
}

/* Preselect selects from the query string (e.g. ?package=Full+Session).
   Each select names its parameter in data-prefill-param. Only a value
   matching one of the select's own options is applied; unknown parameters
   (including the retired ?type=) and
   anything else is ignored. The visitor can still change it. */
function prefillFromQuery() {
  const params = new URLSearchParams(window.location.search);
  bookingForm
    .querySelectorAll("select[data-prefill-param]")
    .forEach((select) => {
      const wanted = params
        .get(select.dataset.prefillParam)
        ?.trim()
        .toLowerCase();
      if (!wanted) return;
      const match = [...select.options].find(
        (option) => option.value && option.value.toLowerCase() === wanted,
      );
      if (match) select.value = match.value;
    });
}

if (bookingForm) {
  prefillFromQuery();
  let sending = false;

  bookingForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    /* A second submit (double click, Enter key) while a request is
       in flight is ignored. */
    if (sending) return;
    sending = true;

    submitButton.disabled = true;
    submitButton.textContent = "Sending...";
    bookingForm.setAttribute("aria-busy", "true");
    setStatus("Sending your request…", false);

    try {
      const response = await fetch(bookingForm.action, {
        method: "POST",
        body: new FormData(bookingForm),
        headers: { Accept: "application/json" },
      });

      if (response.ok) {
        /* Only clear and redirect once Formspree confirms success;
           on any failure the visitor's answers stay in the form. */
        bookingForm.reset();
        window.location.href = "thank-you.html";
        return;
      }
      setStatus(await errorMessage(response), true);
    } catch (error) {
      setStatus(GENERIC_ERROR, true);
      console.error(error);
    }

    sending = false;
    bookingForm.removeAttribute("aria-busy");
    submitButton.disabled = false;
    submitButton.textContent = "Send Booking Request";
  });
}

/* =========================================
   MOTION (docs/design.md, "Motion")
   Everything typographic arrives by opacity alone: nothing slides, rises or
   settles. An element says how it arrives with data-reveal:
     text   a heading that fades in word by word, left to right, with the
            copy around it following as one soft group; on a heading
            itself, just the heading
     list   its children, one after another (prints, plates, steps)
     photo  a photograph that settles as it fades in
     clip   a photograph unveiled from its foot
     soft   a photograph that only fades in
   With data-enter it plays on load (the first screen, which style.css
   holds back for it); otherwise it waits off-screen and plays once, as it
   first comes into view. Timings are style.css's motion tokens. Nothing is
   held back under reduced motion, and anything that is on screen, focused
   or printed is shown at once.
========================================= */

(() => {
  const root = document.documentElement;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const targets = [...document.querySelectorAll("[data-reveal]")];

  /* The longest the first screen waits for its type before it plays. */
  const FONT_WAIT = 150;

  /* Text on screen when the page opens begins this long after the title
     does (about when the title's own copy would), and each further block
     a step after the one before it (two steps at most, so a tall window's
     last block still finishes in about two seconds). */
  const LOAD_LEAD = 400;
  const LOAD_STEP = 200;

  if (
    !targets.length ||
    reduce.matches ||
    !("animate" in Element.prototype) ||
    !("IntersectionObserver" in window)
  ) {
    root.classList.add("motion-ready");
    return;
  }

  /** The motion tokens, read when a reveal starts (phones set their own). */
  function timing() {
    const style = getComputedStyle(root);
    const value = (name) => style.getPropertyValue(name).trim();
    const ms = (name) => {
      const v = value(name);
      return parseFloat(v) * (v.endsWith("ms") ? 1 : 1000);
    };
    return {
      ease: value("--ease-fade"),
      easeMask: value("--ease-mask"),
      content: ms("--dur-content"),
      word: ms("--dur-word"),
      photo: ms("--dur-photo"),
      photoFade: ms("--dur-photo-fade"),
      staggerWord: ms("--stagger-word"),
      staggerItem: ms("--stagger-item"),
      staggerGroup: ms("--stagger-group"),
      cap: ms("--stagger-cap"),
      scale: parseFloat(value("--scale-photo")),
    };
  }

  /* ---------- Moving parts ---------- */

  const fadeIn = (el, duration, delay, easing) =>
    el.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration,
      delay,
      easing,
      fill: "backwards",
    });

  /** A photograph settling inside its frame. */
  const settle = (img, scale, duration, delay, easing) =>
    img.animate([{ transform: `scale(${scale})` }, { transform: "none" }], {
      duration,
      delay,
      easing,
      fill: "backwards",
    });

  /* ---------- Splitting a heading ---------- */

  /**
   * Wraps each word of a heading in an inline span, so the words can fade in
   * one after another. The spans are plain inline text: wrapping, hyphen
   * breaks and the accessible name are the heading's own. The words stay
   * wrapped once they have faded in: they are invisible when the split is
   * made, and putting the original text back would only risk a sub-pixel
   * shift of a word that is already showing. Returns the spans, or null if
   * the split would change the heading's height (it is then put back).
   */
  function split(heading) {
    const saved = heading.cloneNode(true);
    const height = heading.getBoundingClientRect().height;
    const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
    const texts = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) texts.push(n);

    const parts = [];
    for (const node of texts) {
      const fragment = document.createDocumentFragment();
      for (const token of node.data.split(/(\s+)/).filter(Boolean)) {
        if (/^\s/.test(token)) {
          fragment.append(token);
          continue;
        }
        const word = document.createElement("span");
        word.className = "rv-word";
        word.textContent = token;
        fragment.append(word);
        parts.push(word);
      }
      node.replaceWith(fragment);
    }
    if (Math.abs(heading.getBoundingClientRect().height - height) > 1) {
      heading.replaceChildren(...saved.childNodes);
      return null;
    }
    return parts;
  }

  /** Plays a heading from `start`; returns when its copy may follow. */
  function playHeading(heading, start, t) {
    const parts = split(heading);
    if (!parts) {
      fadeIn(heading, t.word, start, t.ease);
      return start + t.word * 0.35;
    }
    const gap = Math.min(t.staggerWord, t.cap / Math.max(1, parts.length - 1));
    parts.forEach((part, i) => fadeIn(part, t.word, start + i * gap, t.ease));
    return start + (parts.length - 1) * gap * 0.5 + t.word * 0.35;
  }

  const isHeading = (el) => /^H[1-6]$/.test(el.tagName);

  /* ---------- Players: one per data-reveal kind ---------- */

  const players = {
    text(el, start, t) {
      if (isHeading(el)) return playHeading(el, start, t);
      const children = [...el.children];
      const h = children.findIndex(isHeading);
      const follow = h < 0 ? start : playHeading(children[h], start, t);
      let order = 0;
      children.forEach((child, i) => {
        if (i === h) return;
        // Every page says its title first and its copy after it, in reading
        // order, even copy that sits above the title. A link above it is
        // wayfinding, so it arrives with the title instead of waiting.
        if (i < h && child.matches("a")) {
          fadeIn(child, t.content, start, t.ease);
          return;
        }
        const delay = follow + Math.min(order++ * t.staggerGroup, t.cap);
        fadeIn(child, t.content, delay, t.ease);
      });
    },

    list(el, start, t) {
      [...el.children].forEach((child, i) => {
        const item =
          child.tagName === "PICTURE" ? child.querySelector("img") : child;
        if (!item) return;
        const delay = start + Math.min(i * t.staggerItem, t.cap);
        // A frame in a strip only appears; anything else fades in, and its
        // photograph settles as it does.
        if (item.tagName === "IMG") {
          fadeIn(item, t.photoFade, delay, t.ease);
          return;
        }
        const img = item.querySelector("img");
        fadeIn(item, img ? t.photoFade : t.content, delay, t.ease);
        if (img) settle(img, t.scale, t.photo, delay, t.ease);
      });
    },

    photo(el, start, t) {
      fadeIn(el, t.photoFade, start, t.ease);
      const img = el.querySelector("img");
      if (img) settle(img, t.scale, t.photo, start, t.ease);
    },

    clip(el, start, t) {
      el.animate(
        [{ clipPath: "inset(100% 0 0 0)" }, { clipPath: "inset(0 0 0 0)" }],
        {
          duration: t.photo,
          delay: start,
          easing: t.easeMask,
          fill: "backwards",
        },
      );
      const img = el.querySelector("img");
      const deeper = 1 + (t.scale - 1) * 2;
      if (img) settle(img, deeper, t.photo * 1.25, start, t.ease);
    },

    soft(el, start, t) {
      fadeIn(el, t.photoFade, start, t.ease);
    },
  };

  function play(el, extra = 0) {
    const start = Number(el.dataset.revealDelay ?? 0) + extra;
    players[el.dataset.reveal]?.(el, start, timing());
  }

  /* ---------- When ---------- */

  /* A reveal starts as an element's top edge comes up from the foot of the
     screen, so it is well under way by the time it reaches reading height;
     one that lands in the very last strip (the end of the page) starts
     after a moment anyway. */
  const near = new IntersectionObserver(
    (entries) => entries.forEach((e) => e.isIntersecting && reveal(e.target)),
    { rootMargin: "0px 0px -5% 0px" },
  );
  const edge = new IntersectionObserver((entries) =>
    entries.forEach((e) => {
      if (e.isIntersecting) setTimeout(() => reveal(e.target), 300);
    }),
  );

  /* A fast scroll can carry a section past without it ever being seen (a
     jump to the end, a restored position). Whatever then lies wholly above
     the screen is simply shown, so scrolling back up finds it whole and
     never fades in behind the visitor. */
  let passing = false;
  function showPassed() {
    passing = false;
    document.querySelectorAll(".rv-wait").forEach((el) => {
      if (el.getBoundingClientRect().bottom >= 0) return;
      near.unobserve(el);
      edge.unobserve(el);
      el.classList.remove("rv-wait");
    });
  }
  window.addEventListener(
    "scroll",
    () => {
      if (passing) return;
      passing = true;
      requestAnimationFrame(showPassed);
    },
    { passive: true },
  );

  function reveal(el) {
    if (!el.classList.contains("rv-wait")) return;
    near.unobserve(el);
    edge.unobserve(el);
    el.classList.remove("rv-wait");
    play(el);
  }

  /** Everything at rest, now: reduced motion switched on, or printing. */
  function showAll() {
    document.querySelectorAll(".rv-wait").forEach((el) => {
      near.unobserve(el);
      edge.unobserve(el);
      el.classList.remove("rv-wait");
    });
    document.getAnimations().forEach((a) => a.finish());
  }

  reduce.addEventListener("change", (e) => e.matches && showAll());
  window.addEventListener("beforeprint", showAll);
  // Keyboard focus never lands in something that is still waiting: a parked
  // block is revealed, and a block that has begun to arrive but whose
  // part holding the focus has not yet started to fade (it waits its turn
  // behind the title) is brought in at once, so the focus ring is never
  // invisible.
  document.addEventListener("focusin", (e) => {
    const waiting = e.target.closest?.(".rv-wait");
    if (waiting) reveal(waiting);
    const block = e.target.closest?.("[data-reveal], [data-enter]");
    if (!block) return;
    for (const a of block.getAnimations({ subtree: true })) {
      // Not yet started: still inside its delay.
      if (Number(a.currentTime) < Number(a.effect?.getTiming().delay)) {
        a.finish();
      }
    }
  });

  /**
   * Text that is on screen when the page opens, which style.css has held
   * back for this script: a first screen's children (data-enter) or a text
   * block itself. `extra` lets later blocks follow the title.
   */
  function enter(el, extra = 0) {
    const kids = el.hasAttribute("data-enter") ? [...el.children] : [el];
    const shown = kids.map((k) => Number(getComputedStyle(k).opacity));
    if (shown.every((o) => o === 0)) {
      play(el, extra);
      return;
    }
    // A slow script: style.css's own fallback has begun to show it, so
    // finish that fade from wherever it has got to, never a jump.
    const t = timing();
    kids.forEach((kid, i) => {
      if (shown[i] < 1) {
        kid.animate([{ opacity: shown[i] }, { opacity: 1 }], {
          duration: t.content * (1 - shown[i]),
          easing: t.ease,
        });
      }
    });
  }

  async function start() {
    try {
      // Measure letters in the real type, but never wait long for it.
      await Promise.race([
        document.fonts?.ready,
        new Promise((resolve) => setTimeout(resolve, FONT_WAIT)),
      ]);
      const screen = window.innerHeight;
      let arrivals = 0;
      for (const el of targets) {
        if (el.hasAttribute("data-enter")) {
          enter(el);
          continue;
        }
        const r = el.getBoundingClientRect();
        if (r.top < screen) {
          // Text already in view as the page opens (a description beside a
          // photograph, a tall window) arrives just after the title, without
          // a scroll; anything else in view, or passed (a restored scroll),
          // stays still.
          if (el.dataset.reveal === "text" && r.bottom > 0) {
            enter(el, LOAD_LEAD + Math.min(arrivals++, 2) * LOAD_STEP);
          }
          continue;
        }
        el.classList.add("rv-wait");
        near.observe(el);
        edge.observe(el);
      }
    } catch (error) {
      // Whatever went wrong, nothing stays hidden.
      showAll();
      console.error(error);
    } finally {
      root.classList.add("motion-ready");
    }
  }

  start();
})();
