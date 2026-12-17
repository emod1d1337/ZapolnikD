export async function onRequest({ request, env }) {
  if (!env.API_ORIGIN) {
    return new Response("API_ORIGIN is not configured", { status: 500 });
  }
  const incoming = new URL(request.url);
  const upstream = new URL(env.API_ORIGIN);
  upstream.pathname = incoming.pathname;
  upstream.search = incoming.search;
  return fetch(new Request(upstream.toString(), request));
}
