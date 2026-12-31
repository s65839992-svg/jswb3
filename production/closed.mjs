// Binding preparation only. Never load application code, secrets or storage.
export default {
  fetch() {
    return new Response(null, {
      status: 503,
      headers: {"Cache-Control": "no-store", "X-Robots-Tag": "noindex"}
    });
  }
};
