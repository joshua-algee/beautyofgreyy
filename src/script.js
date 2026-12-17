/* =========================================
   MOBILE NAVIGATION
========================================= */

const navToggle = document.querySelector(".nav-toggle");
const navLinks = document.querySelector(".nav-links");
// The toggle always reads "Menu": its open state is aria-expanded (and its
// style), so the visible text and the accessible name never disagree.

if (navToggle && navLinks) {
  navToggle.addEventListener("click", () => {
    const isOpen = navLinks.classList.toggle("open");

    navToggle.setAttribute("aria-expanded", isOpen);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !navLinks.classList.contains("open")) return;

    navLinks.classList.remove("open");

    navToggle.setAttribute("aria-expanded", "false");

    navToggle.focus();
  });

  const links = navLinks.querySelectorAll("a");

  links.forEach((link) => {
    link.addEventListener("click", () => {
      navLinks.classList.remove("open");

      navToggle.setAttribute("aria-expanded", "false");
    });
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
