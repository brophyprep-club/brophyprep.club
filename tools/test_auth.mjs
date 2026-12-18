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
function github(u, o) {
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
  return J({}, 201);
}
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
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

console.log("-- recorded leaders go straight through, with a repo");
const spare = JSON.parse(readFileSync(new URL("../clubs.json", import.meta.url))).map((c) => c.slug).filter((s) => !["chess", "ai-innovation-council", "fpv", "rc"].includes(s) && !JSON.parse(readFileSync(new URL("../mirror.json", import.meta.url)))[s]);
r = await owner("/api/request", { slug: spare[0], kind: "ai", wantsRepo: true, github: "octocat" });
check("a repo request waits while GitHub isn't connected", r.j.auto === false && r.j.why.startsWith("GitHub isn't connected") && ghCalls.length === 0);
env.GITHUB_APP_ID = "4242"; env.GITHUB_APP_KEY = ghKeys.privateKey;
r = await owner("/api/request", { slug: "ai-innovation-council", kind: "ai", wantsRepo: true, github: "octocat, @second-user, bad_name!, ../x" });
let mine = r.j.requests[0];
check("a recorded leader is approved without an admin", r.j.auto === true && mine.status === "approved" && mine.doneBy === "auto");
check("the repo is made in the organization", ghCalls[0].path === "/orgs/brophyprep-club/repos" && ghCalls[0].body.name === "ai-innovation-council" && mine.made.repo === "https://github.com/brophyprep-club/ai-innovation-council");
const puts = ghCalls.filter((c) => c.path.includes("/contents/"));
check("it gets a starter page and the rules file", puts.map((c) => c.path.split("/contents/")[1]).join(), "index.html,CLAUDE.md");
const starter = Buffer.from(puts[0].body.content, "base64").toString();
check("the starter page has the club's name and the back link", starter.includes("AI Innovation Council") && starter.includes('href="https://brophyprep.club/"'));
check("hosting is switched on", ghCalls.some((c) => c.path === "/repos/brophyprep-club/ai-innovation-council/pages" && c.body.source.branch === "main"));
check("only real GitHub usernames are invited", mine.made.invited.join() === "octocat,second-user" && mine.made.failed.length === 2 && !ghCalls.some((c) => c.path.includes("..")));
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
