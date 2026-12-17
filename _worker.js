// brophyprep.club router (Cloudflare Pages, advanced mode).
//  1. /api/*      Google sign-in for Brophy accounts
//  2. /<club>/*   a live copy ("mirror") of that club's own site, from mirror.json
//  3. everything else: the static files in this folder
//
// Settings it reads (Cloudflare > Pages project > Settings > Variables and Secrets):
//   GOOGLE_CLIENT_ID  plain text, from Google Cloud
//   SESSION_SECRET    secret, signs the sign-in cookie
//   EDITOR_KEY        secret, matches a signed-in email to editors.json without storing emails
//   ADMIN_EMAILS      secret, comma-separated emails that are site admins

const DOMAINS = ["brophybroncos.org", "brophyprep.org"];
const TEACHER_DOMAIN = "brophyprep.org";
const PRIVATE = /^\/(tools\/|editors\.json|mirror\.json|wrangler\.toml|_worker\.js|\.)/;
const COOKIE = "bp_s";
const enc = new TextEncoder();

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.hostname.startsWith("www.")) { url.hostname = url.hostname.slice(4); return Response.redirect(url.href, 301); }
    try {
      if (url.pathname.startsWith("/api/")) return await api(req, env, url);
      if (PRIVATE.test(url.pathname)) return new Response("Not found", { status: 404 });
      const slug = url.pathname.split("/")[1];
      const site = slug && (await asset(env, url, "/mirror.json"))[slug];
      if (site) return await mirror(req, url, slug, site);
      const back = await strayLink(req, env, url);
      if (back) return Response.redirect(back, 302);
      return env.ASSETS.fetch(req);
    } catch (e) {
      return json({ error: "Something went wrong." }, 500);
    }
  },
};

// Some club sites (Google Sites) change pages with their own script, which asks for the page's
// original path, such as /standings. When that request comes from inside a mirror, send it back in.
const OURS = /^\/(api|img|edit|clubs\.js|site\.css|index\.html|404\.html|favicon\.ico)?(\/|$)/;
async function strayLink(req, env, url) {
  if (req.method !== "GET" || OURS.test(url.pathname)) return null;
  let ref; try { ref = new URL(req.headers.get("referer") || ""); } catch { return null; }
  if (ref.origin !== url.origin) return null;
  const slug = ref.pathname.split("/")[1];
  const site = slug && (await asset(env, url, "/mirror.json"))[slug];
  if (!site || site.mode === "redirect") return null;
  const base = new URL(site.url), home = "/" + slug + "/";
  let rest = null;
  if (base.pathname === "/") rest = url.pathname.slice(1);
  else if (url.pathname.startsWith(base.pathname)) rest = url.pathname.slice(base.pathname.length);
  else if (url.pathname + "/" === base.pathname) rest = "";
  return rest === null ? null : url.origin + home + rest + url.search;
}

/* ---------- small helpers ---------- */
const cache = {};
async function asset(env, url, path) {
  if (!cache[path]) {
    const r = await env.ASSETS.fetch(new Request(new URL(path, url.origin)));
    cache[path] = r.ok ? await r.json() : {};
  }
  return cache[path];
}
const json = (o, status = 200, headers = {}) =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...headers } });
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function hmac(key, text) {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, enc.encode(text));
}

/* ---------- 1. sign-in ---------- */
async function api(req, env, url) {
  const path = url.pathname;
  if (path === "/api/config") return json({ clientId: env.GOOGLE_CLIENT_ID || null, mirror: true });
  if (path === "/api/me") return json({ user: await session(req, env) });
  if (req.method !== "POST") return json({ error: "Not found" }, 404);
  if (req.headers.get("origin") !== url.origin) return json({ error: "Wrong origin" }, 403);
  if (path === "/api/logout") return json({ ok: true }, 200, { "set-cookie": `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` });
  if (path === "/api/login") {
    if (!env.GOOGLE_CLIENT_ID || !env.SESSION_SECRET) return json({ error: "Sign-in is not set up yet." }, 503);
    let body; try { body = await req.json(); } catch { return json({ error: "Bad request" }, 400); }
    const g = await verifyGoogle(String(body.credential || ""), env.GOOGLE_CLIENT_ID);
    if (!g.ok) return json({ error: g.why }, 401);
    const email = g.claims.email.toLowerCase();
    const editors = await asset(env, url, "/editors.json");
    const mine = env.EDITOR_KEY ? hex(await hmac(env.EDITOR_KEY, email)) : "";
    const user = {
      email, name: g.claims.given_name || g.claims.name || email.split("@")[0],
      role: admins(env).includes(email) ? "admin" : g.claims.hd === TEACHER_DOMAIN ? "teacher" : "student",
      clubs: Object.keys(editors).filter((s) => editors[s].includes(mine)),
      exp: Math.floor(Date.now() / 1000) + 30 * 86400,
    };
    const payload = b64u(enc.encode(JSON.stringify(user)));
    const sig = b64u(await hmac(env.SESSION_SECRET, payload));
    return json({ user }, 200, { "set-cookie": `${COOKIE}=${payload}.${sig}; Path=/; Max-Age=${30 * 86400}; HttpOnly; Secure; SameSite=Lax` });
  }
  return json({ error: "Not found" }, 404);
}
const admins = (env) => (env.ADMIN_EMAILS || "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);

export async function session(req, env) {
  if (!env.SESSION_SECRET) return null;
  const m = (req.headers.get("cookie") || "").match(new RegExp(`(?:^|; )${COOKIE}=([^;]+)`));
  if (!m) return null;
  const [payload, sig] = m[1].split(".");
  if (!payload || !sig) return null;
  const k = await crypto.subtle.importKey("raw", enc.encode(env.SESSION_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  let good = false; try { good = await crypto.subtle.verify("HMAC", k, unb64u(sig), enc.encode(payload)); } catch {}
  if (!good) return null;
  const user = JSON.parse(new TextDecoder().decode(unb64u(payload)));
  return user.exp > Date.now() / 1000 ? user : null;
}

let certs = { at: 0, keys: [] };
export async function verifyGoogle(token, clientId) {
  const no = (why) => ({ ok: false, why });
  const parts = token.split(".");
  if (parts.length !== 3) return no("That sign-in did not come through. Try again.");
  let head, c;
  try { head = JSON.parse(new TextDecoder().decode(unb64u(parts[0]))); c = JSON.parse(new TextDecoder().decode(unb64u(parts[1]))); }
  catch { return no("That sign-in did not come through. Try again."); }
  if (head.alg !== "RS256") return no("That sign-in did not come through. Try again.");
  if (Date.now() - certs.at > 3600e3 || !certs.keys.some((k) => k.kid === head.kid)) {
    const r = await fetch("https://www.googleapis.com/oauth2/v3/certs");
    if (r.ok) certs = { at: Date.now(), keys: (await r.json()).keys || [] };
  }
  const jwk = certs.keys.find((k) => k.kid === head.kid);
  if (!jwk) return no("Could not check that sign-in with Google. Try again.");
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const good = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, unb64u(parts[2]), enc.encode(parts[0] + "." + parts[1]));
  if (!good) return no("That sign-in did not come through. Try again.");
  if (c.aud !== clientId || !["accounts.google.com", "https://accounts.google.com"].includes(c.iss)) return no("That sign-in was for a different site.");
  if (!(c.exp > Date.now() / 1000)) return no("That sign-in expired. Try again.");
  const email = String(c.email || "").toLowerCase();
  if (c.email_verified !== true || !DOMAINS.includes(c.hd) || !email.endsWith("@" + c.hd)) return no("Use your Brophy Google account (brophybroncos.org or brophyprep.org).");
  return { ok: true, claims: c };
}

/* ---------- 2. club site mirrors ---------- */
const PILL = `<a href="/" style="position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:2147483000;display:inline-flex;align-items:center;gap:7px;background:#fffdf8;color:#1d1b19;border:1px solid #e2dacb;border-radius:999px;padding:5px 12px 5px 6px;font:500 12px ui-monospace,Menlo,Consolas,monospace;text-decoration:none;box-shadow:0 6px 16px -8px rgba(0,0,0,.55)"><span style="width:20px;height:20px;border-radius:6px;background:#8c1526;color:#fff;display:inline-grid;place-items:center;font:15px Georgia,serif">B</span>brophyprep.club</a>`;

// Script-free copies lose the site's own menu, so this small one is built from the page's links.
const MENU = `<script>(()=>{const home="HOME",seen=new Set(),L=[];
document.querySelectorAll("nav a[href]").forEach(a=>{const h=a.getAttribute("href"),t=a.textContent.trim();if(h.startsWith(home)&&t&&!seen.has(h)){seen.add(h);L.push([h,t])}});
if(L.length<2)return;const b=document.createElement("div");
b.style.cssText="position:sticky;top:0;z-index:2147482999;display:flex;gap:4px;overflow-x:auto;padding:8px 12px;background:#fffdf8;border-bottom:1px solid #e2dacb;font:500 13px system-ui,sans-serif;white-space:nowrap";
const here=location.pathname.replace(/\\/$/,"");
L.forEach(([h,t])=>{const a=document.createElement("a");a.href=h;a.textContent=t;const on=h.replace(/\\/$/,"")===here;
a.style.cssText="padding:5px 11px;border-radius:999px;text-decoration:none;color:"+(on?"#fffdf8":"#1d1b19")+";background:"+(on?"#1d1b19":"transparent");b.append(a)});
document.body.prepend(b)})()</script>`;
const GHOST = "sites.google.com", GPIC = "~/sitesv-images-rt/", GFULL = "https://sites.google.com/sitesv-images-rt/";

async function mirror(req, url, slug, site) {
  if (site.mode === "redirect") return Response.redirect(site.url, 302);
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("This copy is read-only.", { status: 405 });
  const home = "/" + slug + "/";
  if (url.pathname === "/" + slug) return Response.redirect(url.origin + home + url.search, 301);
  const base = new URL(site.url);                       // the club's real site, ends with /
  const rest = url.pathname.slice(home.length);
  // Google only lets its own pages show a Google Sites picture, so those come through here too.
  const up = rest.startsWith(GPIC) && base.host === GHOST ? new URL("/" + rest.slice(2) + url.search, base.origin) : new URL(rest + url.search, base);
  if (!up.href.startsWith(base.href) && !up.pathname.startsWith("/" + GPIC.slice(2))) return new Response("Not found", { status: 404 });
  const r = await fetch(up.href, {
    method: req.method, redirect: "follow",
    headers: { "user-agent": req.headers.get("user-agent") || "Mozilla/5.0", accept: req.headers.get("accept") || "*/*", "accept-language": req.headers.get("accept-language") || "en-US" },
    cf: { cacheTtl: 300, cacheEverything: true },
  });
  const final = new URL(r.url || up.href);
  if (final.host !== base.host) return new Response("This club's site is not public right now.", { status: 502 });
  const type = r.headers.get("content-type") || "";
  const headers = new Headers({ "content-type": type, "cache-control": "public, max-age=300" });
  if (!type.includes("text/html")) return new Response(r.body, { status: r.status, headers });

  // Point every link at the clean address instead of the original one.
  const fix = (u) => {
    if (!u || /^(#|data:|mailto:|tel:|javascript:|blob:)/i.test(u)) return u;
    if (still && u.startsWith(GFULL)) return home + GPIC + u.slice(GFULL.length);
    if (u.startsWith(base.href)) return home + u.slice(base.href.length);
    if (u + "/" === base.href) return home;
    if (u.startsWith("//")) return u;
    if (u.startsWith("/")) {
      if (base.pathname === "/") return home + u.slice(1);
      if (u.startsWith(base.pathname)) return home + u.slice(base.pathname.length);
      if (u + "/" === base.pathname) return home;
      return base.origin + u;                           // shared files on the original host
    }
    return u;                                           // relative links already work
  };
  const still = site.static ?? base.host === GHOST;
  const attr = (name) => ({ element(el) { const v = el.getAttribute(name); if (v != null) el.setAttribute(name, fix(v)); } });
  const srcset = { element(el) { const v = el.getAttribute("srcset"); if (v) el.setAttribute("srcset", v.split(",").map((p) => { const [u, ...d] = p.trim().split(/\s+/); return [fix(u), ...d].join(" "); }).join(", ")); } };
  // Pages on sites.google.com run a script that sends visitors back to Google when the address
  // is not Google's, so those copies are served without scripts.
  let rw = new HTMLRewriter();
  if (still) rw = rw.on("[style]", { element(el) { const v = el.getAttribute("style"); if (v.includes(GFULL)) el.setAttribute("style", v.split(GFULL).join(home + GPIC)); } });
  if (still) rw = rw.on("script", { element(el) { el.remove(); } }).on("noscript", { element(el) { el.removeAndKeepContent(); } });
  return rw
    .on("a[href], link[href], area[href]", attr("href"))
    .on("script[src], img[src], source[src], iframe[src], video[src], audio[src], embed[src]", attr("src"))
    .on("img[srcset], source[srcset]", srcset)
    .on("video[poster]", attr("poster"))
    .on("form[action]", attr("action"))
    .on("link[rel=canonical]", { element(el) { el.remove(); } })
    .on("head", { element(el) { el.append(`<link rel="canonical" href="${final.href.replace(/"/g, "&quot;")}">`, { html: true }); } })
    .on("body", { element(el) { el.append(PILL + (still ? MENU.replace("HOME", home) : ""), { html: true }); } })
    .transform(new Response(r.body, { status: r.status, headers }));
}
