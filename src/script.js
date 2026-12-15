/* =========================================
   MOBILE NAVIGATION
========================================= */

const navToggle = document.querySelector(".nav-toggle");
const navLinks = document.querySelector(".nav-links");

if (navToggle && navLinks) {
  navToggle.addEventListener("click", () => {
    const isOpen = navLinks.classList.toggle("open");

    navToggle.setAttribute("aria-expanded", isOpen);

    navToggle.textContent = isOpen ? "✕" : "☰";
  });

  const links = navLinks.querySelectorAll("a");

  links.forEach((link) => {
    link.addEventListener("click", () => {
      navLinks.classList.remove("open");

      navToggle.setAttribute("aria-expanded", "false");

      navToggle.textContent = "☰";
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

/* Preselect the session type from the query string (e.g. ?type=Graduation).
   Only a value matching one of the select's own options is applied;
   anything else is ignored. The visitor can still change it. */
function prefillFromQuery() {
  const select = bookingForm.querySelector("select[data-prefill-param]");
  if (!select) return;
  const wanted = new URLSearchParams(window.location.search)
    .get(select.dataset.prefillParam)
    ?.trim()
    .toLowerCase();
  if (!wanted) return;
  const match = [...select.options].find(
    (option) => option.value && option.value.toLowerCase() === wanted,
  );
  if (match) select.value = match.value;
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
