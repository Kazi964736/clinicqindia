// Serves the ClinicQ app on clinicqindia.com.
//
// The website (index.html and its pictures) stays here. Every other address is the app: it is
// fetched from the Apper host and sent back under clinicqindia.com, so patient and staff links,
// QR codes and WhatsApp links all keep the clinicqindia.com address.
//
// Cloudflare Pages cannot do this in _redirects (a 200 rule to another domain is ignored), which is
// why the old "/*  https://clinicq-native.apper.so/:splat  200" rule only ever showed the website.
//
// No loop: the app only sends visitors to clinicqindia.com from its own "/" when it is NOT on
// clinicqindia.com (components/LandingFrame.jsx), and "/" stays the website here.

const APP_HOST = 'clinicq-native.apper.so';

// The website's own files. Everything else belongs to the app.
const SITE_FILES = new Set([
  '/index.html',
  '/favicon.ico',
  '/favicon-32.png',
  '/icon-180.png',
  '/icon-192.png',
  '/icon-512.png',
  '/og.png',
  '/og-image.jpg',
  '/site.webmanifest',
  '/robots.txt',
  '/sitemap.xml',
]);

// "/" is the website, except:
// - "/?__p=/doctor/login": the app's hand-off for deep links (its 404 page and public/*/index.html send here);
// - "/?source=pwa": the installed app's start address (the app's manifest.webmanifest);
// - a script on an app page fetching "/" (the app's update check and its offline worker read the
//   app's index.html at "/"). Browsers mark those with Sec-Fetch-Mode other than "navigate";
//   people and search engines opening "/" still get the website.
export function isApp(request) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path.startsWith('/cdn-cgi/')) return false;
  if (SITE_FILES.has(path)) return false;
  if (path !== '/') return true;
  if (url.searchParams.has('__p')) return true;
  if (url.searchParams.get('source') === 'pwa') return true;
  const mode = request.headers.get('Sec-Fetch-Mode');
  return Boolean(mode) && mode !== 'navigate';
}

// Keeps the visitor on the domain they used when the app answers with a redirect to its own host.
function localLocation(location, origin) {
  try {
    const u = new URL(location, `https://${APP_HOST}`);
    if (u.hostname === APP_HOST) {
      return origin + u.pathname + u.search + u.hash;
    }
  } catch (e) {
    // not a valid address: leave it as it was
  }
  return location;
}

export async function proxy(request, fetchImpl = fetch) {
  const url = new URL(request.url);
  const upstream = new URL(url.pathname + url.search, `https://${APP_HOST}`);

  const headers = new Headers(request.headers);
  headers.set('X-Forwarded-Host', url.host);
  headers.set('X-Forwarded-Proto', 'https');
  headers.delete('Cookie'); // the website's cookies are not the app's business

  const init = {
    method: request.method,
    headers,
    redirect: 'manual',
  };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = request.body;
    init.duplex = 'half'; // needed by some runtimes when the body is a stream
  }

  const res = await fetchImpl(new Request(upstream.toString(), init));
  const out = new Response(res.body, res);

  const location = out.headers.get('Location');
  if (location) {
    out.headers.set('Location', localLocation(location, url.origin));
  }
  // A cookie tied to the Apper host would be refused by the browser on clinicqindia.com.
  const cookies = typeof out.headers.getSetCookie === 'function' ? out.headers.getSetCookie() : [];
  if (cookies.length) {
    out.headers.delete('Set-Cookie');
    for (const c of cookies) {
      out.headers.append('Set-Cookie', c.replace(/;\s*Domain=[^;]*/i, ''));
    }
  }
  return out;
}

export async function onRequest(context) {
  // TEMPORARY preview check, removed before merge.
  const dbg = new URL(context.request.url);
  if (dbg.searchParams.has('__mwdebug') || dbg.pathname === '/__mwdebug') {
    return new Response('MWDEBUG path=' + dbg.pathname + ' query=' + dbg.search + ' isApp=' + isApp(context.request) + ' mode=' + context.request.headers.get('Sec-Fetch-Mode'), { headers: { 'content-type': 'text/plain' } });
  }
  if (!isApp(context.request)) {
    return context.next();
  }
  try {
    return await proxy(context.request);
  } catch (e) {
    // Apper could not be reached: send the visitor to the app's own address rather than show an error.
    const url = new URL(context.request.url);
    return Response.redirect(`https://${APP_HOST}${url.pathname}${url.search}`, 302);
  }
}
