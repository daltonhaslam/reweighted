// Vercel Web Analytics queue stub. Loaded as a deferred classic script before the deferred /_vercel/insights/script.js, so it still runs first.
// beforeSend keeps only the page path: the query string (which names a hospital) and the hash are dropped.
window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
window.va("beforeSend", function (event) {
  try { var u = new URL(event.url); event.url = u.origin + u.pathname; } catch (e) {}
  return event;
});
