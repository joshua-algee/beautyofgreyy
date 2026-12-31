// Keeps the "Website update" box current while the page is open, and wires its
// "Try again" button (includes/publishing.php).
(function () {
  const box = document.querySelector(".bog-publishing");
  if (!box) return;
  const message = box.querySelector("[role=status]");
  const button = box.querySelector("button");
  const detail = box.querySelector(".bog-publishing-detail");

  function show(now) {
    // Only when it changed: screen readers announce every rewrite.
    if (message.textContent !== now.message) message.textContent = now.message;
    button.parentElement.hidden = !now.retry;
    if (detail) detail.textContent = now.detail;
  }
  const ask = (method) =>
    window.wp
      .apiFetch({ path: "/bog/v1/publishing", method })
      .then(show)
      .catch(() => {}); // offline or signed out: the next check tries again

  button.addEventListener("click", () => {
    button.disabled = true;
    ask("POST").finally(() => {
      button.disabled = false;
    });
  });
  setInterval(() => {
    if (!document.hidden) ask("GET");
  }, 10000);
})();
