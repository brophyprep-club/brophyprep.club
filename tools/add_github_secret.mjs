// Puts the GitHub App's id and private key into a local file that wrangler can upload, without printing either.
// Run:  node tools/add_github_secret.mjs <path to the downloaded .pem> <App ID>
// Then: npx -y wrangler@4 pages secret bulk secrets-github.json --project-name brophyprep-club
import { readFileSync, writeFileSync } from "node:fs";
const [pem, id] = process.argv.slice(2);
if (!pem || !/^\d+$/.test(id || "")) { console.error("Usage: node tools/add_github_secret.mjs <file.pem> <App ID number>"); process.exit(1); }
const key = readFileSync(pem, "utf8");
if (!/-----BEGIN (RSA )?PRIVATE KEY-----/.test(key)) { console.error("That file doesn't look like a GitHub App private key."); process.exit(1); }
writeFileSync(new URL("../secrets-github.json", import.meta.url), JSON.stringify({ GITHUB_APP_ID: id, GITHUB_APP_KEY: key }));
console.log("Wrote secrets-github.json (kept out of git). Nothing was printed.");
