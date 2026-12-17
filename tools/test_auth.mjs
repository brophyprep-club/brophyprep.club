// Checks the sign-in rules without Google: makes its own key pair and pretends to be Google's key server.
// Run: node tools/test_auth.mjs
import worker, { verifyGoogle, session } from "../_worker.js";
const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
const jwk = { ...(await crypto.subtle.exportKey("jwk", publicKey)), kid: "test", alg: "RS256", use: "sig" };
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => String(u).includes("googleapis.com/oauth2/v3/certs") ? new Response(JSON.stringify({ keys: [jwk] })) : realFetch(u, o);
const b = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
const CID = "test-client.apps.googleusercontent.com", now = Math.floor(Date.now() / 1000);
async function token(claims, key = privateKey) {
  const body = b({ alg: "RS256", kid: "test" }) + "." + b({ iss: "https://accounts.google.com", aud: CID, exp: now + 600, email_verified: true, ...claims });
  return body + "." + Buffer.from(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, Buffer.from(body))).toString("base64url");
}
const other = (await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])).privateKey;
let fail = 0; const check = (name, got, want) => { const ok = got === want; if (!ok) fail++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : `(got ${got})`); };

check("student accepted", (await verifyGoogle(await token({ email: "astudent27@brophybroncos.org", hd: "brophybroncos.org" }), CID)).ok, true);
check("teacher accepted", (await verifyGoogle(await token({ email: "ateacher@brophyprep.org", hd: "brophyprep.org" }), CID)).ok, true);
check("gmail refused", (await verifyGoogle(await token({ email: "someone@gmail.com" }), CID)).ok, false);
check("other school refused", (await verifyGoogle(await token({ email: "x@xavier.org", hd: "xavier.org" }), CID)).ok, false);
check("domain/email mismatch refused", (await verifyGoogle(await token({ email: "x@gmail.com", hd: "brophyprep.org" }), CID)).ok, false);
check("expired refused", (await verifyGoogle(await token({ email: "a@brophyprep.org", hd: "brophyprep.org", exp: now - 5 }), CID)).ok, false);
check("wrong site refused", (await verifyGoogle(await token({ email: "a@brophyprep.org", hd: "brophyprep.org", aud: "other" }), CID)).ok, false);
check("forged signature refused", (await verifyGoogle(await token({ email: "a@brophyprep.org", hd: "brophyprep.org" }, other), CID)).ok, false);
check("unverified email refused", (await verifyGoogle(await token({ email: "a@brophyprep.org", hd: "brophyprep.org", email_verified: false }), CID)).ok, false);

// full login through the router, with the real editors.json and local secrets
import { readFileSync } from "node:fs";
const sec = JSON.parse(readFileSync(new URL("../secrets.json", import.meta.url)));
const env = { ...sec, GOOGLE_CLIENT_ID: CID, ASSETS: { fetch: async (r) => { try { return new Response(readFileSync(new URL(".." + new URL(r.url).pathname, import.meta.url))); } catch { return new Response("", { status: 404 }); } } } };
const O = "https://brophyprep.club";
const login = async (claims, origin = O) => worker.fetch(new Request(O + "/api/login", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ credential: await token(claims) }) }), env);
let r = await login({ email: sec.ADMIN_EMAILS, hd: "brophybroncos.org", given_name: "Test" }); let j = await r.json();
check("admin login works", r.status, 200); check("admin role", j.user?.role, "admin");
check("admin's clubs found from the list", j.user?.clubs.includes("fpv") && j.user?.clubs.includes("rc"), true);
const cookie = (r.headers.get("set-cookie") || "").split(";")[0];
check("cookie is HttpOnly+Secure", /HttpOnly/.test(r.headers.get("set-cookie")) && /Secure/.test(r.headers.get("set-cookie")), true);
check("session reads back", (await session(new Request(O, { headers: { cookie } }), env))?.role, "admin");
check("tampered cookie refused", await session(new Request(O, { headers: { cookie: cookie.replace(/.$/, (c) => (c === "A" ? "B" : "A")) } }), env), null);
r = await login({ email: "nobody30@brophybroncos.org", hd: "brophybroncos.org" }); j = await r.json();
check("ordinary student: no clubs, student role", j.user?.role + ":" + j.user?.clubs.length, "student:0");
check("login from another site refused", (await login({ email: sec.ADMIN_EMAILS, hd: "brophybroncos.org" }, "https://evil.example")).status, 403);
for (const p of ["/editors.json", "/tools/sites.json", "/.dev.vars", "/_worker.js", "/mirror.json"])
  check("hidden " + p, (await worker.fetch(new Request(O + p), env)).status, 404);
console.log(fail ? `\n${fail} FAILED` : "\nall passed"); process.exit(fail ? 1 : 0);
