// Checks the sign-in and admin rules without Google, Cloudflare or Claude: it makes its own key pair,
// pretends to be Google's key server, uses an in-memory store, and fakes Claude's reply.
// Run: node tools/test_auth.mjs
import worker, { verifyGoogle, session } from "../_worker.js";
import { readFileSync } from "node:fs";
const gen = () => crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const { publicKey, privateKey } = await gen(), other = (await gen()).privateKey;
const jwk = { ...(await crypto.subtle.exportKey("jwk", publicKey)), kid: "test", alg: "RS256", use: "sig" };
let claudeCalls = [];
// A pretend GitHub: checks the app's signed pass, then records what the site asks it to do.
const { generateKeyPairSync, createVerify } = await import("node:crypto");
const ghKeys = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs1", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const ghCalls = [], ghRepos = new Set();
// people on the pretend GitHub: the code they'd come back with, and who they are
const ghPeople = { "code-micah-1": { id: 1001, login: "micah-gh" }, "code-kid-22": { id: 1002, login: "kid-gh" }, "code-teach-3": { id: 1003, login: "teach-gh" } };
const ghCollab = new Set(), ghInvites = new Map(); let ghInviteSeq = 500, ghSecretSeen = "";
const ghById = (id) => Object.values(ghPeople).find((p) => p.id === +id), ghByLogin = (l) => Object.values(ghPeople).find((p) => p.login === l);
function github(u, o) {
  if (o.headers.authorization.startsWith("Bearer ghu_")) {   // a person's one-time pass: only "who am I?"
    const who = ghPeople[o.headers.authorization.slice(11)];
    return new Response(JSON.stringify(u.endsWith("/user") && who ? who : {}), { status: u.endsWith("/user") && who ? 200 : 403 });
  }
  const path = u.slice("https://api.github.com".length), auth = o.headers.authorization.slice(7), body = o.body ? JSON.parse(o.body) : null;
  const J = (x, status = 200) => new Response(JSON.stringify(x), { status });
  if (path.startsWith("/orgs/brophyprep-club/installation") || path.startsWith("/app/")) {
    const [h, p, s] = auth.split("."), claims = JSON.parse(Buffer.from(p, "base64url"));
    const good = createVerify("RSA-SHA256").update(h + "." + p).verify(ghKeys.publicKey, Buffer.from(s, "base64url")) && claims.iss === "4242" && claims.exp - claims.iat <= 600;
    if (!good) return J({ message: "bad pass" }, 401);
    return path.startsWith("/orgs/") ? J({ id: 7 }) : J({ token: "ghs_test" }, 201);
  }
  if (auth !== "ghs_test") return J({}, 401);
  ghCalls.push({ method: o.method, path, body });
  if (path === "/orgs/brophyprep-club/repos") { if (ghRepos.has(body.name)) return J({}, 422); ghRepos.add(body.name); return J({}, 201); }
  let m;
  if ((m = path.match(/^\/user\/(\d+)$/))) return ghById(m[1]) ? J(ghById(m[1])) : J({}, 404);
  if ((m = path.match(/^\/repos\/brophyprep-club\/([^/]+)\/collaborators\/([^/]+)$/))) {
    const key = m[1] + "/" + m[2], who = ghByLogin(m[2]);
    if (!ghRepos.has(m[1]) || !who) return J({}, 404);
    if (o.method === "GET" || !o.method) return new Response(null, { status: ghCollab.has(key) ? 204 : 404 });
    if (o.method === "DELETE") { ghCollab.delete(key); return new Response(null, { status: 204 }); }
    if (ghCollab.has(key)) return new Response(null, { status: 204 });
    ghInvites.set(++ghInviteSeq, { repo: m[1], invitee: who }); return J({ id: ghInviteSeq }, 201);
  }
  if ((m = path.match(/^\/repos\/brophyprep-club\/([^/]+)\/invitations(?:\?.*)?$/))) return J([...ghInvites].filter(([, i]) => i.repo === m[1]).map(([id, i]) => ({ id, invitee: i.invitee })));
  if ((m = path.match(/^\/repos\/brophyprep-club\/([^/]+)\/invitations\/(\d+)$/))) { ghInvites.delete(+m[2]); return new Response(null, { status: 204 }); }
  return J({}, 201);
}
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  if (u === "https://github.com/login/oauth/access_token") { const b = JSON.parse(o.body); ghSecretSeen = b.client_secret;
    return new Response(JSON.stringify(b.client_id === "Iv1.test" && b.client_secret === "gh-secret" && ghPeople[b.code] && b.redirect_uri === "https://my.brophyprep.club/api/github/callback" ? { access_token: "ghu_" + b.code } : { error: "bad_verification_code" })); }
  if (u.startsWith("https://api.github.com/")) return github(u, o);
  if (u.startsWith("https://brophyprep-club.github.io/")) return new Response("<html><body><h1>New club site</h1></body></html>", { headers: { "content-type": "text/html" } });
  if (u.startsWith("https://sites.google.com/view/oddclub")) return new Response("<html><body><h1>FLAGME</h1></body></html>", { headers: { "content-type": "text/html" } });
  if (u.includes("googleapis.com/oauth2/v3/certs")) return new Response(JSON.stringify({ keys: [jwk] }));
  if (u.startsWith("https://api.anthropic.com/v1/messages") && o.body.includes('"decision"')) { claudeCalls.push({ headers: o.headers, body: JSON.parse(o.body) });   // "may this club have this address?"
    const wants = /Requested address: \/([a-z0-9-]+)/.exec(JSON.parse(o.body).messages[0].content)[1];
    return new Response(JSON.stringify({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(wants === "sports" ? { decision: "ask", reason: "Several clubs could claim it." } : { decision: "approve", reason: "Fits the club." }) }], usage: {} })); }
  if (u.startsWith("https://sites.google.com/view/chessclub")) return new Response(`<html><body><h1>Chess Club</h1></body></html>`, { headers: { "content-type": "text/html" } });
  if (u.startsWith("https://api.anthropic.com/v1/messages")) { claudeCalls.push({ headers: o.headers, body: JSON.parse(o.body) });
    return new Response(JSON.stringify({ stop_reason: "end_turn", content: [{ type: "thinking", thinking: "" }, { type: "text", text: JSON.stringify(o.body.includes("FLAGME") ? { verdict: "look", summary: "Something to check.", notes: ["A line to look at."] } : { verdict: "ok", summary: "A normal club page.", notes: [] }) }], usage: { input_tokens: 9000, output_tokens: 200 } })); }
  if (u.startsWith("https://www.brophyracing.club/")) return new Response(`<html><body><h1>Racing</h1><a href="/standings">Standings</a><script>secret()</script></body></html>`, { headers: { "content-type": "text/html" } });
  throw new Error("unexpected fetch " + u);
};
const b = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
const CID = "test-client.apps.googleusercontent.com", now = Math.floor(Date.now() / 1000);
async function token(claims, key = privateKey) {
  const body = b({ alg: "RS256", kid: "test" }) + "." + b({ iss: "https://accounts.google.com", aud: CID, exp: now + 600, email_verified: true, ...claims });
  return body + "." + Buffer.from(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, Buffer.from(body))).toString("base64url");
}
let fail = 0; const check = (name, got, want = true) => { const ok = got === want; if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `(got ${JSON.stringify(got)})`); };
const stu = (e) => ({ email: e, hd: "brophybroncos.org" }), tea = (e) => ({ email: e, hd: "brophyprep.org" });

console.log("-- Google token checks");
let v = await verifyGoogle(await token(stu("astudent27@brophybroncos.org")), CID); check("student accepted as Brophy", v.ok && v.brophy);
v = await verifyGoogle(await token(tea("ateacher@brophyprep.org")), CID); check("teacher accepted as Brophy", v.ok && v.brophy);
v = await verifyGoogle(await token({ email: "someone@gmail.com" }), CID); check("gmail is real but not Brophy", v.ok && !v.brophy);
check("fake Brophy address refused", (await verifyGoogle(await token({ email: "x@brophyprep.org" }), CID)).ok, false);
check("expired refused", (await verifyGoogle(await token({ ...tea("a@brophyprep.org"), exp: now - 5 }), CID)).ok, false);
check("made for another site refused", (await verifyGoogle(await token({ ...tea("a@brophyprep.org"), aud: "other" }), CID)).ok, false);
check("forged signature refused", (await verifyGoogle(await token(tea("a@brophyprep.org"), other), CID)).ok, false);
check("unverified email refused", (await verifyGoogle(await token({ ...tea("a@brophyprep.org"), email_verified: false }), CID)).ok, false);

const sec = JSON.parse(readFileSync(new URL("../secrets.json", import.meta.url)));
const OWNER = sec.ADMIN_EMAILS.split(",")[0];
const store = new Map();
const BP = { get: async (k, type) => (store.has(k) ? (type === "json" ? JSON.parse(store.get(k)) : store.get(k)) : null), put: async (k, v) => void store.set(k, v), delete: async (k) => void store.delete(k) };
const env = { ...sec, GOOGLE_CLIENT_ID: CID, BP, ASSETS: { fetch: async (r) => { try { return new Response(readFileSync(new URL(".." + new URL(r.url).pathname, import.meta.url))); } catch { return new Response("", { status: 404 }); } } } };
const O = "https://my.brophyprep.club", PUB = "https://brophyprep.club";   // account address, public address
const login = async (claims, origin = O) => { const r = await worker.fetch(new Request(O + "/api/login", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ credential: await token(claims) }) }), env);
  return { status: r.status, j: await r.json(), cookie: (r.headers.get("set-cookie") || "").split(";")[0], raw: r.headers.get("set-cookie") || "" }; };
const as = (cookie) => async (path, body) => { const r = await worker.fetch(new Request(O + path, body ? { method: "POST", headers: { origin: O, cookie, "content-type": "application/json" }, body: JSON.stringify(body) } : { headers: { cookie } }), env); return { status: r.status, j: await r.json() }; };

console.log("-- signing in");
const ow = await login(stu(OWNER)); const owner = as(ow.cookie);
check("owner signs in", ow.status, 200); check("owner role", ow.j.user?.role, "owner");
check("owner's clubs come from the school list", ow.j.user?.clubs.includes("fpv") && ow.j.user?.clubs.includes("rc"));
check("cookie is HttpOnly + Secure", /HttpOnly/.test(ow.raw) && /Secure/.test(ow.raw));
check("cookie holds only email, name, expiry", Object.keys(JSON.parse(Buffer.from(ow.cookie.split("=")[1].split(".")[0], "base64url"))).sort().join(), "email,exp,name");
check("tampered cookie refused", await session(new Request(O, { headers: { cookie: ow.cookie.replace(/.(?=.{6}$)/, (c) => (c === "A" ? "B" : "A")) } }), env), null);
const kid = await login(stu("kid27@brophybroncos.org")); const kidA = as(kid.cookie);
check("ordinary student: student role, no clubs", kid.j.user?.role + ":" + kid.j.user?.clubs.length, "student:0");
check("sign-in from another site refused", (await login(stu(OWNER), "https://evil.example")).status, 403);

console.log("-- outside (non-Brophy) accounts");
let g = await login({ email: "parent@gmail.com", given_name: "Pat" });
check("outside account must wait", g.status === 403 && g.j.pending === true && !g.cookie);
check("student can't see admin tools", (await kidA("/api/admin")).status, 403);
let ad = await owner("/api/admin"); check("owner sees the request", ad.j.pending?.[0]?.email, "parent@gmail.com");
await owner("/api/admin/access", { email: "parent@gmail.com", action: "approve" });
g = await login({ email: "parent@gmail.com", given_name: "Pat" }); check("approved outside account gets in as guest", g.j.user?.role, "guest");
await owner("/api/admin/access", { email: "parent@gmail.com", action: "deny" });
check("turned-down account is locked out again", (await as(g.cookie)("/api/me")).j.user, null);
check("and can't sign back in", (await login({ email: "parent@gmail.com" })).status, 403);

console.log("-- site admins");
const t1 = await login(tea("ateacher@brophyprep.org")); const teach = as(t1.cookie);
check("teacher starts as teacher", t1.j.user?.role, "teacher");
check("teacher can't make themselves admin", (await teach("/api/admin/admins", { email: "ateacher@brophyprep.org", action: "add" })).status, 403);
await owner("/api/admin/admins", { email: "ateacher@brophyprep.org", action: "add" });
check("owner made the teacher an admin", (await teach("/api/me")).j.user?.role, "admin");
check("an admin can't add more admins", (await teach("/api/admin/admins", { email: "kid27@brophybroncos.org", action: "add" })).status, 403);
check("an admin can approve accounts", (await teach("/api/admin/access", { email: "coach@gmail.com", action: "approve" })).status, 200);

console.log("-- club editors");
check("student can't open a club they don't run", (await kidA("/api/club?slug=chess")).status, 403);
check("owner can open any club", (await owner("/api/club?slug=chess")).status, 200);
check("admin can open any club", (await teach("/api/club?slug=chess")).status, 200);
await owner("/api/club/editors", { slug: "chess", email: "kid27@brophybroncos.org", action: "add" });
check("added student now runs that club", (await kidA("/api/me")).j.user?.clubs.join(), "chess");
let r = await kidA("/api/club/editors", { slug: "chess", email: "mentor@gmail.com", action: "add" });
check("outside email asks for a confirm first", r.status === 409 && r.j.needConfirm === true);
r = await kidA("/api/club/editors", { slug: "chess", email: "mentor@gmail.com", action: "add", confirmOutside: true });
check("with the confirm it is added", r.j.editors?.includes("mentor@gmail.com"));
check("that outside editor can sign in", (await login({ email: "mentor@gmail.com" })).j.user?.clubs.join(), "chess");
check("student still can't touch another club", (await kidA("/api/club/editors", { slug: "fpv", email: "kid27@brophybroncos.org", action: "add" })).status, 403);
check("junk email refused", (await kidA("/api/club/editors", { slug: "chess", email: "not an email", action: "add" })).status, 400);

console.log("-- Claude review");
check("admin can't set the key", (await teach("/api/admin/key", { key: "sk-ant-" + "a".repeat(40) })).status, 403);
check("bad key refused", (await owner("/api/admin/key", { key: "hello" })).status, 400);
check("review needs a key first", (await owner("/api/admin/review", { slug: "racing" })).status, 400);
const KEY = "sk-ant-test-" + "k".repeat(40);
r = await owner("/api/admin/key", { key: KEY });
check("key saved, only its last 4 shown", r.j.ai?.set === true && !JSON.stringify(r.j).includes(KEY) && r.j.ai.hint.endsWith(KEY.slice(-4)));
r = await teach("/api/admin/review", { slug: "racing" });
check("review runs and is stored", r.j.reviews?.racing?.verdict, "ok");
const c = claudeCalls[0];
check("it asked Haiku", c?.body.model, "claude-haiku-5-5");
check("it sent the key and API version", c?.headers["x-api-key"] === KEY && c?.headers["anthropic-version"] === "2026-10-21");
check("it read two pages, scripts stripped", r.j.reviews.racing.pages.join() === "/,/standings" && !c.body.messages[0].content.includes("secret()"));
check("cost is recorded (cents)", r.j.reviews.racing.cents, 0.1);
check("club with no site can't be reviewed", (await owner("/api/admin/review", { slug: "chess" })).status, 404);

console.log("-- asking for a page");
const hit = (u, h = {}) => worker.fetch(new Request(u, { headers: h, redirect: "manual" }), env);

globalThis.HTMLRewriter ??= class { on() { return this; } transform(r) { return r; } };   // Cloudflare-only; a pass-through is enough here
const page = (u, ctx) => worker.fetch(new Request(u, { headers: { accept: "text/html" }, redirect: "manual" }), env, ctx);
check("a listed club with no page opens its card", (await page(PUB + "/chess/")).headers.get("location"), PUB + "/?club=chess");
check("link must be https and public", (await kidA("/api/request", { slug: "chess", kind: "google", url: "http://10.0.0.1/" })).status, 400);
check("link can't point back at this site", (await kidA("/api/request", { slug: "chess", kind: "google", url: "https://brophyprep.club/fpv/" })).status, 400);
check("club must be on the list", (await kidA("/api/request", { slug: "made-up", kind: "google" })).status, 400);
r = await kidA("/api/request", { slug: "chess", kind: "google", url: "https://sites.google.com/view/chessclub/home" });
check("someone not recorded as a leader is asked for a note", r.status === 409 && r.j.needNote === true);
r = await kidA("/api/request", { slug: "chess", kind: "google", url: "https://sites.google.com/view/chessclub/home", note: "<b>hi</b> I run this club now" });
check("with a note it is saved as waiting", r.j.requests?.[0]?.status === "pending" && r.j.auto === false);
check("and says why it wasn't automatic", r.j.why.startsWith("Not on the school's list"));
check("asking twice is refused", (await kidA("/api/request", { slug: "chess", kind: "google" })).status, 400);
check("a student can't approve it", (await kidA("/api/admin/request", { id: r.j.requests[0].id, action: "approve" })).status, 403);
ad = await owner("/api/admin");
check("admin sees it, with Claude's read of the site", ad.j.requests?.[0]?.ai?.verdict, "ok");
check("the note can't carry HTML", ad.j.requests[0].note, "bhi/b I run this club now");
check("still no page before approval", (await page(PUB + "/chess/")).status, 302);
ad = await owner("/api/admin/request", { id: ad.j.requests[0].id, action: "approve" });
check("approved: gone from the waiting list", ad.j.requests.length, 0);
check("approved: the club's page is live", (await page(PUB + "/chess/")).status, 200);
check("approved: the home page is told", (await (await hit(PUB + "/api/config")).json()).live.join(), "chess");
check("approved: Claude's review is on file", ad.j.reviews.chess?.verdict, "ok");
check("approved: the asker can manage the club", (await kidA("/api/club?slug=chess")).j.site, "https://sites.google.com/view/chessclub/");
console.log("-- check for updates");
r = await kidA("/api/club/refresh", { slug: "chess" });
check("a leader can check their page for updates", r.status === 200 && r.j.ok === true && r.j.at > 0);
check("a second click right away doesn't check again", (await kidA("/api/club/refresh", { slug: "chess" })).j.again, true);
{ const pg = await worker.fetch(new Request(PUB + "/chess/", { headers: { accept: "text/html" } }), env, { waitUntil() {} });
  check("after a check the page is served fresh", pg.status + ":" + pg.headers.get("cache-control"), "200:no-cache");
  check("and the check leaves no trace in the page", (await pg.text()).includes("_bp"), false); }
check("someone who doesn't run the club can't check it", (await as((await login(stu("other28@brophybroncos.org"))).cookie)("/api/club/refresh", { slug: "chess" })).status, 403);
check("a club with no page has nothing to check", (await owner("/api/club/refresh", { slug: "advocacy" })).status, 404);

console.log("-- recorded leaders go straight through, with a repo");
const spare = JSON.parse(readFileSync(new URL("../clubs.json", import.meta.url))).map((c) => c.slug).filter((s) => !["chess", "ai-innovation-council", "fpv", "rc"].includes(s) && !JSON.parse(readFileSync(new URL("../mirror.json", import.meta.url)))[s]);
r = await owner("/api/request", { slug: spare[0], kind: "ai", wantsRepo: true, github: "octocat" });
check("a repo request waits while GitHub isn't connected", r.j.auto === false && r.j.why.startsWith("GitHub isn't connected") && ghCalls.length === 0);
env.GITHUB_APP_ID = "4242"; env.GITHUB_APP_KEY = ghKeys.privateKey;
r = await owner("/api/request", { slug: "ai-innovation-council", kind: "ai", wantsRepo: true, github: "octocat, @second-user, bad_name!, ../x" });
let mine = r.j.requests.find((x) => x.slug === "ai-innovation-council");   // not [0]: two requests can share a millisecond
check("a recorded leader is approved without an admin", r.j.auto === true && mine.status === "approved" && mine.doneBy === "auto");
check("the repo is made in the organization", ghCalls[0].path === "/orgs/brophyprep-club/repos" && ghCalls[0].body.name === "ai-innovation-council" && mine.made.repo === "https://github.com/brophyprep-club/ai-innovation-council");
const puts = ghCalls.filter((c) => c.path.includes("/contents/"));
check("it gets a starter page and the rules file", puts.map((c) => c.path.split("/contents/")[1]).join(), "index.html,CLAUDE.md");
const starter = Buffer.from(puts[0].body.content, "base64").toString();
check("the starter page has the club's name and the back link", starter.includes("AI Innovation Council") && starter.includes('href="https://brophyprep.club/"'));
check("hosting is switched on", ghCalls.some((c) => c.path === "/repos/brophyprep-club/ai-innovation-council/pages" && c.body.source.branch === "main"));
check("typed GitHub usernames are never given access", mine.made.invited.length === 0 && !ghCalls.some((c) => c.path.includes("/collaborators/")));
check("the club's address shows the new site", (await page(PUB + "/ai-innovation-council/")).status, 200);
r = await owner("/api/request", { slug: spare[1], kind: "google", url: "https://sites.google.com/view/oddclub" });
check("a leader's link Claude flags still waits for an admin", r.j.auto === false && r.j.why.startsWith("Claude flagged"));
r = await owner("/api/request", { slug: "fpv", kind: "own", url: "https://sites.google.com/view/chessclub" });
check("a club that already has a page always waits", r.j.auto === false && r.j.why === "This club already has a page.");
const n0 = ghCalls.length;
r = await kidA("/api/request", { slug: spare[2], kind: "ai", wantsRepo: true, github: "octocat", note: "I started this club last week." });
check("no repo is made until an admin approves", r.j.auto === false && ghCalls.length === n0);
ad = await owner("/api/admin"); ad = await owner("/api/admin/request", { id: ad.j.requests.find((x) => x.slug === spare[2]).id, action: "approve" });
check("then the admin's approval makes it", ghCalls.length > n0 && (await page(PUB + "/" + spare[2] + "/")).status === 200);
for (const x of (await owner("/api/admin")).j.requests) await owner("/api/admin/request", { id: x.id, action: "deny" });

console.log("-- GitHub accounts");
const AIC = "ai-innovation-council", gh = (who) => who("/api/github");
const calls = (re, method) => ghCalls.filter((c) => re.test(c.path) && (!method || c.method === method)).length;
check("signed out: nothing", (await as("")("/api/github")).status, 401);
check("not offered on the public address", (await worker.fetch(new Request(PUB + "/api/github/start", { method: "POST", headers: { origin: PUB, cookie: ow.cookie } }), env)).status, 404);
check("connecting is refused until the app's sign-in settings exist", (await owner("/api/github/start", {})).status, 503);
env.GITHUB_CLIENT_ID = "Iv1.test"; env.GITHUB_CLIENT_SECRET = "gh-secret";
const start = async (cookie) => { const r = await worker.fetch(new Request(O + "/api/github/start", { method: "POST", headers: { origin: O, cookie, "content-type": "application/json" }, body: "{}" }), env);
  const to = new URL((await r.json()).url); return { to, state: to.searchParams.get("state"), ticket: r.headers.get("set-cookie") }; };
const finish = async (cookie, ticket, state, code) => (await worker.fetch(new Request(`${O}/api/github/callback?code=${code}&state=${state}`, { headers: { cookie: cookie + (ticket ? "; " + ticket.split(";")[0] : "") }, redirect: "manual" }), env)).headers.get("location");
let s1 = await start(ow.cookie);
check("it sends people to GitHub with our app, our return address and a one-time ticket", s1.to.origin + s1.to.pathname === "https://github.com/login/oauth/authorize" && s1.to.searchParams.get("client_id") === "Iv1.test" && s1.to.searchParams.get("redirect_uri") === O + "/api/github/callback" && s1.state.length >= 30);
check("it asks for no access to anyone's repositories", s1.to.searchParams.has("scope"), false);
check("the ticket is HttpOnly, Secure and only for this", /HttpOnly/.test(s1.ticket) && /Secure/.test(s1.ticket) && /Path=\/api\/github/.test(s1.ticket) && /SameSite=Lax/.test(s1.ticket));
check("an answer with the wrong ticket number is refused", await finish(ow.cookie, s1.ticket, "x".repeat(32), "code-micah-1"), O + "/manage/?gh=state");
check("an answer with no ticket is refused", await finish(ow.cookie, null, s1.state, "code-micah-1"), O + "/manage/?gh=state");
check("one person's ticket doesn't work in another person's session", await finish(kid.cookie, s1.ticket, s1.state, "code-kid-22"), O + "/manage/?gh=state");
check("a made-up code from GitHub is refused", await finish(ow.cookie, s1.ticket, s1.state, "code-nobody-9"), O + "/manage/?gh=failed");
check("nothing was linked by any of that", (await gh(owner)).j.link, null);
s1 = await start(ow.cookie);
check("the real answer links the account", await finish(ow.cookie, s1.ticket, s1.state, "code-micah-1"), O + "/manage/?gh=ok");
let view = (await gh(owner)).j;
check("the dashboard shows the verified username and number", view.link.login === "micah-gh" && view.link.id === 1001 && view.link.avatar === "https://avatars.githubusercontent.com/u/1001?s=96");
check("the app's secret went only to GitHub, and the person's pass was not kept", ghSecretSeen === "gh-secret" && !store.get("state").includes("ghu_") && !store.get("state").includes("gh-secret"));
const site = (v, slug) => v.sites.find((x) => x.slug === slug);
check("they are invited to their club's repo, to edit", site(view, AIC).access.status === "pending" && site(view, AIC).access.invite === "https://github.com/brophyprep-club/ai-innovation-council/invitations" && ghCalls.find((c) => c.method === "PUT" && c.path.endsWith("/collaborators/micah-gh")).body.permission === "push");
check("a club's own outside repo is shown but never touched", site(view, "fpv").repo === "https://github.com/ElMagoCT/brophy-fpv-club" && site(view, "fpv").access.status === "external" && !ghCalls.some((c) => /brophy-fpv-club|ElMagoCT/.test(c.path)));
check("never the site's own repo or the organization's members", ghCalls.some((c) => /brophyprep\.club|\/orgs\/[^/]+\/(members|memberships|teams)|\/admin/.test(c.path)), false);
view = (await owner("/api/github/sync", {})).j;
check("checking again doesn't send a second invitation", calls(/ai-innovation-council\/collaborators\/micah-gh$/, "PUT") === 1 && site(view, AIC).access.status === "pending");
for (const [id, i] of ghInvites) if (i.invitee.id === 1001) { ghInvites.delete(id); ghCollab.add(i.repo + "/micah-gh"); }   // Micah accepts
view = (await owner("/api/github/sync", {})).j;
check("after accepting, access shows as granted", site(view, AIC).access.status, "granted");
ghPeople["code-micah-1"].login = "micah-renamed"; ghCollab.delete(AIC + "/micah-gh"); ghCollab.add(AIC + "/micah-renamed");
view = (await owner("/api/github/sync", {})).j;
check("a changed username is followed by its number", view.link.login === "micah-renamed" && site(view, AIC).access.status === "granted");
let s2 = await start(kid.cookie);
check("a GitHub account can't be linked to two people", await finish(kid.cookie, s2.ticket, s2.state, "code-micah-1"), O + "/manage/?gh=taken");
s2 = await start(kid.cookie);
check("another person links their own", await finish(kid.cookie, s2.ticket, s2.state, "code-kid-22"), O + "/manage/?gh=ok");
view = (await gh(kidA)).j;
check("they are invited only where they are an editor", site(view, spare[2]).access.status === "pending" && calls(/collaborators\/kid-gh$/, "PUT") === 1 && !ghCalls.some((c) => c.path.includes(AIC + "/collaborators/kid-gh")));
check("someone else's club stays closed to them", (await kidA("/api/club/workspace?slug=fpv")).status, 403);
await owner("/api/club/editors", { slug: spare[2], email: "kid27@brophybroncos.org", action: "remove" });
check("removed as an editor: the open invitation is withdrawn", [...ghInvites.values()].some((i) => i.invitee.id === 1002), false);
check("and the dashboard no longer lists it", site((await gh(kidA)).j, spare[2]) === undefined);
ghCollab.add(AIC + "/teach-gh");                              // this teacher already had access, given by a person
await owner("/api/club/editors", { slug: AIC, email: "ateacher@brophyprep.org", action: "add" });
let s3 = await start(t1.cookie); await finish(t1.cookie, s3.ticket, s3.state, "code-teach-3");
check("access someone already had counts as granted, with no invitation", site((await gh(teach)).j, AIC).access.status === "granted" && calls(/collaborators\/teach-gh$/, "PUT") === 0);
await owner("/api/club/editors", { slug: AIC, email: "ateacher@brophyprep.org", action: "remove" });
check("and is never taken away by this site", ghCollab.has(AIC + "/teach-gh") && calls(/collaborators\/teach-gh$/, "DELETE") === 0);
r = await owner("/api/admin/github-sync", { from: 0 });
check("an admin can re-check everyone", r.j.done === true && r.j.total === 3);
check("a student can't", (await kidA("/api/admin/github-sync", { from: 0 })).status, 403);
view = (await owner("/api/github/disconnect", {})).j;
check("disconnecting removes the link and the access this site gave", view.link === null && !ghCollab.has(AIC + "/micah-renamed") && site(view, AIC).access.status === "connect");
check("nothing about them is left in storage", /micah-renamed|"1001"|:1001/.test(store.get("state")), false);

console.log("-- repos and AI prompts");
let ws = (await owner("/api/club/workspace?slug=" + AIC)).j;
check("a managed site knows its repo and live address", ws.repo === "https://github.com/brophyprep-club/ai-innovation-council" && ws.live === PUB + "/ai-innovation-council/" && ws.managed === true);
const P = ws.prompts.build;
check("the build prompt is about this club", ["AI Innovation Council", ws.repo, ws.live, "curious about AI", "club period C1", "CLAUDE.md", "`main`", "Back to brophyprep.club", "/ai-innovation-council/", "[Describe your request here]", "Work only inside this club's repository"].every((x) => P.includes(x)));
check("the continue prompt protects existing work", ["keep working on", "Keep the existing design", "look through every page", ws.repo, "[Describe your request here]"].every((x) => ws.prompts.continue.includes(x)));
check("prompts carry no emails, keys or passes", /@brophy|@gmail|sk-ant|ghs_|ghu_|gh-secret|BEGIN/.test(JSON.stringify(ws.prompts) + JSON.stringify((await owner("/api/club/workspace?slug=fpv")).j.prompts)), false);
ws = (await owner("/api/club/workspace?slug=fpv")).j;
check("a club's own repo: prompt says publishing is theirs", ws.managed === false && ws.prompts.continue.includes("belongs to the club") && ws.prompts.continue.includes("https://github.com/ElMagoCT/brophy-fpv-club"));
ws = (await owner("/api/club/workspace?slug=chess")).j;
check("a Google Site gets a writing prompt, not a code one", ws.kind === "google" && ws.repo === null && ws.prompts.kind === "content" && ws.prompts.content.includes("Google Sites") && ws.prompts.content.includes("Chess"));
ws = (await owner("/api/club/workspace?slug=" + spare[5])).j;
check("a club with nothing yet has no made-up repo", ws.kind === "none" && ws.repo === null && ws.live === null);
check("an admin can record a club's own repo", (await owner("/api/admin/repo", { slug: "racing", repo: "https://github.com/some-owner/racing-site/" })).j.repos?.racing?.url, "https://github.com/some-owner/racing-site");
check("which then shows on that site", (await owner("/api/club/workspace?slug=racing")).j.repo, "https://github.com/some-owner/racing-site");
check("not a repo inside the organization", (await owner("/api/admin/repo", { slug: "racing", repo: "https://github.com/brophyprep-club/brophyprep.club" })).status, 400);
check("not something that isn't a GitHub repo", (await owner("/api/admin/repo", { slug: "racing", repo: "https://evil.example/x/y" })).status, 400);
check("a student can't record one", (await kidA("/api/admin/repo", { slug: "chess", repo: "https://github.com/a/b" })).status, 403);
check("the public never sees the repo list file", (await worker.fetch(new Request(PUB + "/repos.json"), env)).status, 404);

console.log("-- extra addresses");
r = await kidA("/api/club/alias", { slug: "chess", alias: " Check Mate ", action: "add" });
check("Claude approves a fitting address", r.j.aliases?.find((a) => a.name === "check-mate")?.status, "approved");
check("Claude was shown every club", claudeCalls.at(-1).body.messages[0].content.includes("(/fpv)") && claudeCalls.at(-1).body.model === "claude-haiku-5-5");
check("it works right away", (await page(PUB + "/check-mate/")).status, 200);
r = await kidA("/api/club/alias", { slug: "chess", alias: "sports", action: "add" });
check("an address Claude isn't sure about waits for an admin", r.j.aliases.find((a) => a.name === "sports").status, "pending");
check("and doesn't work yet", (await page(PUB + "/sports/")).status, 404);
ad = await owner("/api/admin/alias", { alias: "sports", action: "approve" });
check("admin approves it", (await page(PUB + "/sports/")).status, 200);
for (const bad of ["fpv", "robotics", "admin", "api", "brophy", "a", "x".repeat(31), "../etc"])
  check("refused address: " + bad.slice(0, 12), (await kidA("/api/club/alias", { slug: "chess", alias: bad, action: "add" })).status, 400);
check("another club can't take a used address", (await owner("/api/club/alias", { slug: "fpv", alias: "check-mate", action: "add" })).status, 400);
check("can't ask for a club you don't run", (await kidA("/api/club/alias", { slug: "fpv", alias: "drones", action: "add" })).status, 403);
r = await kidA("/api/club/alias", { slug: "chess", alias: "knights", action: "add" });
check("at most 3 per club", (await kidA("/api/club/alias", { slug: "chess", alias: "rooks", action: "add" })).status, 400);
r = await kidA("/api/club/alias", { slug: "chess", alias: "knights", action: "remove" });
check("a club can give one back", r.j.aliases.some((a) => a.name === "knights"), false);
check("without a Claude key, an admin decides", await (async () => { const k = store.get("secret:anthropic"); store.delete("secret:anthropic"); const x = await kidA("/api/club/alias", { slug: "chess", alias: "pawns", action: "add" }); store.set("secret:anthropic", k); return x.j.aliases.find((a) => a.name === "pawns").status; })(), "pending");

console.log("-- daily review");
{ const st = JSON.parse(store.get("state")); st.reviews.racing.at = 1; store.set("state", JSON.stringify(st)); }
const before = claudeCalls.length, jobs = [];
await page(PUB + "/racing/", { waitUntil: (p) => jobs.push(p) }); await Promise.all(jobs);
check("opening a club site with an old review re-reads it", JSON.parse(store.get("state")).reviews.racing.at > 1 && claudeCalls.length === before + 1);
jobs.length = 0; await page(PUB + "/racing/", { waitUntil: (p) => jobs.push(p) }); await Promise.all(jobs);
check("but not again the same day", claudeCalls.length, before + 1);

console.log("-- two addresses");
check("public address has no sign-in API", (await worker.fetch(new Request(PUB + "/api/login", { method: "POST", headers: { origin: PUB, cookie: ow.cookie, "content-type": "application/json" }, body: "{}" }), env)).status, 404);
check("public address has no admin API, even with the cookie", (await hit(PUB + "/api/admin", { cookie: ow.cookie })).status, 404);
check("a club page's script can't post to the account address", (await worker.fetch(new Request(O + "/api/admin/admins", { method: "POST", headers: { origin: PUB, cookie: ow.cookie, "content-type": "application/json" }, body: JSON.stringify({ email: "evil@gmail.com", action: "add" }) }), env)).status, 403);
let w = await hit(O + "/api/whoami", { cookie: ow.cookie, origin: PUB }); let wj = await w.json();
check("whoami answers the public site only", w.headers.get("access-control-allow-origin") === PUB && w.headers.get("access-control-allow-credentials") === "true");
check("whoami gives name, email, role, clubs and nothing else", Object.keys(wj.user).sort().join(), "clubs,email,name,role");
check("admin data is not shared across addresses", (await hit(O + "/api/admin", { cookie: ow.cookie, origin: PUB })).headers.get("access-control-allow-origin"), null);
check("dashboard on the public address forwards to the account one", (await hit(PUB + "/manage/")).headers.get("location"), O + "/manage/");
check("club pages on the account address forward to the public one", (await hit(O + "/racing/")).headers.get("location"), PUB + "/racing/");
check("public address never hands out the Google client id", (await (await hit(PUB + "/api/config")).json()).clientId, null);
check("test address runs both halves together", (await (await hit("https://brophyprep-club.pages.dev/api/config")).json()).clientId, CID);

console.log("-- private files");
for (const p of ["/editors.json", "/tools/sites.json", "/.dev.vars", "/_worker.js", "/mirror.json"])
  check("hidden " + p, (await worker.fetch(new Request(O + p), env)).status + (await worker.fetch(new Request(PUB + p), env)).status, 808);
console.log(fail ? `\n${fail} FAILED` : "\nall passed"); process.exit(fail ? 1 : 0);
