# Google sign-in on your club site

**For now, clubs run their own Google sign-in** (Micah, 2026-12-17). The shared sign-in further down works, but it is optional until the whole site is rolled out.

## Running your own Google sign-in

Your site keeps its own Google client and its own server, exactly as it does today. Two things must know about the new address, or sign-in will fail there:

1. **Your Google client.** In Google Cloud, add `https://brophyprep.club` to the client's Authorized JavaScript origins.
2. **Your server, if you have one.** It must accept requests from `https://brophyprep.club` (its CORS allowed origins), next to the address it already accepts.

One thing to know: every club page shares the address `brophyprep.club`, so anything your site keeps in the browser (`localStorage`, non-HttpOnly cookies) can be read by other clubs' pages. Keep sign-in tokens short-lived, and have your server check them on every request instead of trusting the browser.

# Optional: the shared brophyprep.club sign-in

Club pages at `brophyprep.club/yourclub` can also know who is signed in without building their own sign-in.

## What you get

One request, from any page under `brophyprep.club`:

```js
const res = await fetch("https://my.brophyprep.club/api/whoami", { credentials: "include" });
const { user } = await res.json();   // null when nobody is signed in
// user = { name: "Sam", email: "ssmith27@brophybroncos.org", role: "student", clubs: ["chess"] }
```

- `role` is `student`, `teacher`, `guest` (an approved non-Brophy account), `admin` or `owner`.
- `clubs` lists the club addresses that person can edit.
- To ask someone to sign in, link to `https://my.brophyprep.club/manage/?back=/yourclub/`. They come back to your page afterwards.

That is the whole interface. There is nothing to install and no key to keep.

## What the site knows about a person

Only their name and email address, which Google confirms. It never receives a password and cannot read Gmail, Drive, Classroom or anything else in the account. The sign-in cookie holds the name, the email and an expiry date, signed so it cannot be faked.

## Why sign-in lives on a second address

Your club site's own code runs at `brophyprep.club`. Accounts, the dashboard and everything that can change something run at `my.brophyprep.club`. Browsers treat those as two different sites, so:

- No club page, even a broken or hostile one, can act as a signed-in admin.
- A club page can read `whoami` and nothing else. Every other request from a club page is refused.

## Rules for club sites that use it

1. **Use it to greet and to show or hide things, not as proof.** Anything in the browser can be faked by the person using it. `whoami` is fine for "Welcome, Sam" or showing an officers-only link.
2. **If your club has its own server** (a points tracker, a sign-up sheet that must not be forged), do not trust a name or email your page sends it. Ask a site admin first; a signed pass your server can check is planned but not built yet.
3. **Do not copy names or emails anywhere else.** No analytics, no spreadsheets, no third-party forms. Use them on the page and let them go.
4. **Do not ask for passwords.** Ever. Sign-in happens only on `my.brophyprep.club`.
5. **Never build your own "admin" check from `role`** to protect something that matters. Roles here control brophyprep.club itself, not your club's data.

## For site admins

- The owner (set in the site's private settings) picks the admins on the dashboard. Admins approve outside accounts and can manage every club.
- Outside (non-Brophy) accounts can do nothing until an admin approves them, or a club editor adds them to a club after a warning.
- All of these rules are checked by `node tools/test_auth.mjs`. Run it after any change to `_worker.js`; it must end with "all passed".
