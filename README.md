# mdd-analytics

A native EmDash plugin that sends anonymous, cookieless visit data to a CRM. Add this line to `dependencies` in the site's `package.json`, then run `npm install`:

```json
"mdd-analytics": "npm:@middevondigital/mdd-analytics@0.2.0"
```

> **Warning:** never run a plain `npm install mdd-analytics`. That name on npm isn't ours, so it could install a stranger's code on your server. Always use the full `npm:@middevondigital/mdd-analytics@...` line above. The part before the colon must stay `mdd-analytics`: the plugin looks itself up by that name.

It works like this: browser script > `POST /_emdash/api/plugins/mdd-analytics/collect` on the site > the CRM. All reporting happens in the CRM. The plugin stores nothing and logs nothing.

Needs a Node server (`output: "server"`), Astro 7 and EmDash 1.5 or later. Tested on EmDash 1.5.0, 1.7.0, 1.7.1 and 1.8.0.

## Install

1. Add the dependency line above and run `npm install`.
2. In `astro.config.mjs` add both parts. Without the integration the plugin stays off, because it couldn't recognise signed-in users.

   ```js
   import { mddAnalytics, mddAnalyticsIntegration } from "mdd-analytics";

   export default defineConfig({
     integrations: [
       emdash({ plugins: [mddAnalytics()] }),
       mddAnalyticsIntegration(),
     ],
   });
   ```

3. Check that the layout has EmDash's `EmDashHead` component, which prints the script tag.
4. Check that Nginx sets `X-Real-IP` (`proxy_set_header X-Real-IP $remote_addr;`). It is required, and no other address header is used. Without it the plugin sends a blank address and the CRM refuses every event from the site, because visitors with the same browser would be counted as one person.
   Nginx should also compress JavaScript (`gzip_types text/javascript application/javascript ...`), because the Node server sends the script uncompressed (about 4.5 KB, or 2.3 KB compressed).
5. Forms: when an enquiry has really been accepted, run

   ```js
   document.dispatchEvent(new CustomEvent("mdd:form-success", { detail: { form: "contact" } }));
   ```

   `form` is optional: letters, numbers, `-` and `_`, up to 50 characters.
6. Bookings in a frame: add `data-mdd-booking` to the `<iframe>`. See "Bookings" below.
7. Add the opt-out control and the privacy wording below to the privacy page.
8. Build and deploy, set the two settings and restart.

Pages must be rendered on request. A prerendered page, or one kept in a full-page cache, has the script or not depending on when it was made.

## Settings

Read from `process.env` while the site is running, so a change needs a restart but not a rebuild. Neither has a default.

| Setting | What it is |
| --- | --- |
| `MDD_ANALYTICS_KEY` | This site's secret code. Sent only to the CRM, never to the browser or a log. |
| `MDD_ANALYTICS_URL` | The CRM address that receives events. HTTPS only, except `http://localhost` when `NODE_ENV` isn't `production`. |

If either is missing or invalid the plugin does nothing: no script, no requests, no errors. There is no warning either, so if nothing arrives, check these two first.

`astro dev` and `npm start` don't load `.env` into `process.env`. Locally, set both on the command line. On a server, load the file in the service (for example systemd's `EnvironmentFile`).

## Trust

This is a native plugin, so it runs inside the site's own process with the same access as the site. EmDash doesn't isolate it. It has to be native because it adds a script to pages and reads its settings from the server's environment.

- Capability: `hooks.page-fragments:register`, to add the script tag.
- Allowed hosts: none declared. It contacts only `MDD_ANALYTICS_URL`, directly.
- It has no runtime dependencies and no install scripts.

## Update

Read [CHANGELOG.md](CHANGELOG.md) first.

1. Change the version number at the end of the dependency line in `package.json`. Use an exact version, with no `^` or `~`.
2. Run `npm install`, and commit `package.json` and `package-lock.json` together.
3. Build and deploy as usual.

Your settings, key and visitors' opt-outs carry over. Browsers fetch the new script on their next page, because its address includes the version.

### Update from the plugin folder

If the site has a copy in `plugins/mdd-analytics`, delete that folder, remove `-w mdd-analytics` from the scripts in `package.json`, and replace `"mdd-analytics": "*"` with the line at the top of this page. Run `npm install`. `astro.config.mjs` and `.env` stay as they are.

## Roll back

To go back to the version the site had before:

1. In the site's repository, find the commit that updated the plugin: `git log --oneline -- package.json`.
2. Undo it with `git revert <commit>`. This restores `package.json` and `package-lock.json` together (and the plugin folder, if that is what the update replaced). If the commit changed other things too, put the old version number back by hand and run `npm install` instead.
3. Run `npm ci` and `npm run build` to check it, then push and deploy as usual.
4. View a page's source. The number in `/_mdd/visit.js?v=` should be the old version.

In a hurry, go back to the server's previous release first if your host keeps them, then do the steps above. Otherwise the next deploy brings the newer version back.

Settings, the key and opt-outs aren't affected, and nothing needs undoing in the CRM. To stop counting without a deploy, empty `MDD_ANALYTICS_KEY` and restart.

## Remove

1. To stop counting straight away, delete the two settings and restart.
2. Remove `OptOut` from any page that uses it, or the build will fail. Remove the privacy wording too.
3. Remove the import, `mddAnalytics()` and `mddAnalyticsIntegration()` from `astro.config.mjs`.
4. Run `npm uninstall mdd-analytics`, then build and deploy.

`data-mdd-booking`, `data-mdd-event` and the `mdd:form-success` event do nothing without the plugin and can stay. It leaves nothing in the database. Someone who opted out keeps one harmless local storage flag until they clear their browser.

## What is counted

- Page views, including Astro view transitions, once each. `utm_*` values only on a page view whose address has them.
- Time on page (visible time only) and scroll depth, when the visitor leaves or switches away.
- Clicks on phone, email and map links, file downloads and links to other sites. Never the number or email address.
- Successful forms, confirmed bookings and 404 pages.
- Custom events: `data-mdd-event="open_quote"` on anything clickable, or `window.mddAnalytics.track("open_quote")`. Same rule for names as `form` above; anything else is refused. A link with `data-mdd-event` sends its usual event too.

The title is sent blank if it contains any value from the address's query string, such as a search. Query strings and fragments are never sent from paths, referrers or download links. A UTM value containing `@` is left out, in case it is someone's email address.

## What is not counted

- Signed-in EmDash users. This is checked on the server. A request with an EmDash session cookie is dropped even if the user can't be looked up. The cookie's name comes from the site's final Astro config and is matched with or without `__Host-` or `__Secure-`.
- `/_emdash` pages, previews and the edit view.
- Browsers sending Global Privacy Control or Do Not Track.
- Anyone who has opted out.

No cookies, session storage, IndexedDB or fingerprinting. Local storage holds one flag, `mdd-analytics-opt-out`, only while someone is opted out.

## Privacy wording

A starting point for the privacy page. Check it against what your CRM really does and how long it keeps data. It isn't legal advice.

> **Visitor statistics.** We count visits to this website so we can see which pages are useful. We record the page, the site you came from, any campaign tags in the link you followed, the size of your screen, how long the page was open and how far you scrolled. We also record actions such as sending a form, confirming a booking, downloading a file or following a link. We don't record what you type, or the phone numbers and email addresses you click.
>
> We don't use cookies for this. Our server passes your IP address and browser type to our customer system, which uses them to make an anonymous code that changes every day and to work out your rough location. It then discards them.
>
> We don't count browsers that send Global Privacy Control or Do Not Track. You can also turn counting off for this browser below. That saves one small setting in your browser to remember your choice.

Put the opt-out control under it.

## Opt-out control

```astro
import OptOut from "mdd-analytics/OptOut.astro";

<OptOut class="..." buttonClass="..." />
```

It says whether this browser is being counted and lets the visitor change it. It has no styling of its own. The wording can be changed with `counted`, `countedButton`, `optedOut`, `optedOutButton` and `signal`. It stays hidden while the plugin is off, without JavaScript, and in previews. It also works for signed-in users, but tells them they are being counted when they are not, because the browser can't know.

## Bookings

The page in the frame says when a booking is first confirmed:

```js
if (window.parent !== window) {
  window.parent.postMessage({ type: "mdd:booking", status: "confirmed" }, "*");
}
```

It is accepted only from the window and address of a frame marked `data-mdd-booking`, once per page view.

## Collection route

`POST` only, same origin only (an `Origin` header is required), 4 KB at most, 120 events a minute per visitor. A visitor here is a scrambled IP address plus user agent, held in memory and thrown away each minute.

It replies 204 before contacting the CRM. It also replies 204 when the plugin is off or the visitor isn't counted. Refusals: 400 not a valid event, 403 another origin, 405 method, 413 too large, 429 too many.

## Request to the CRM

`POST` to `MDD_ANALYTICS_URL` with `Authorization: Bearer <MDD_ANALYTICS_KEY>` and `Content-Type: application/json`:

```json
{
  "v": 1,
  "plugin": "0.2.0",
  "id": "0b0f7c0e-6c1b-4f0e-8f43-0a5d3c1c9a55",
  "view": "3f0c8a52-6d0e-4b7e-9d55-0a3f7d1f2b11",
  "sent_at": "2026-01-31T09:30:00.000Z",
  "host": "www.example.com",
  "type": "pageview",
  "name": null,
  "path": "/contact",
  "title": "Contact us",
  "referrer": "www.google.com",
  "screen": "mobile",
  "utm": { "utm_source": "newsletter", "utm_medium": "email" },
  "data": {},
  "client": { "ip": "203.0.113.9", "ua": "Mozilla/5.0 ..." }
}
```

Every field is always present.

| Field | Value |
| --- | --- |
| `v` | Format version, `1`. |
| `plugin` | Plugin version. |
| `id` | UUID, new for every request. |
| `view` | UUID, new for every page view and shared by its events. Never stored in the browser, so it can't link two page views. |
| `sent_at` | ISO 8601, UTC, from the site's server. |
| `host` | The site's host name, with the port if it isn't the standard one. |
| `type` | `pageview`, `engagement` or `event`. |
| `name` | Event name from the table below. `null` for the other two types. |
| `path` | Starts with `/`, up to 500 characters, percent-encoded as in the address. |
| `title` | Page views only, up to 200 characters, never ending part-way through one (an emoji can use several). Otherwise, or when withheld, `""`. |
| `referrer` | Page views only: another site's host name, or `null`. |
| `screen` | `mobile` (under 768 px), `tablet` (under 1024 px) or `desktop`. |
| `utm` | Page views only: any of `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, up to 100 characters each, shortened like the title. `null` when there are none. |
| `data` | See below. `{}` when there is nothing. |
| `client` | The visitor's IP address, from `X-Real-IP`, and user agent (up to 512 characters), for a daily anonymous ID and a rough location. The CRM should then discard them. The address is `""` if `X-Real-IP` is missing or invalid, and the CRM refuses the event (422). |

| `type` | `name` | `data` |
| --- | --- | --- |
| `pageview` | `null` | `{}` |
| `engagement` | `null` | `{ "seconds": 42, "scroll": 80 }` (`scroll` is a percentage) |
| `event` | `phone_click`, `email_click`, `map_click`, `booking_success`, `not_found` | `{}` |
| `event` | `file_download` | `{ "file": "/files/prices.pdf" }` |
| `event` | `outbound_click` | `{ "host": "www.example.org" }` |
| `event` | `form_success` | `{ "form": "contact" }` or `{}` |
| `event` | `custom` | `{ "label": "open_quote" }` |

For the CRM:

- A view can send several `engagement` requests, each with totals so far. Keep the highest `seconds` and `scroll` for each `view`.
- A 404 is a `pageview` and a `not_found` event with the same `view`.
- Requests can arrive out of order.
- Reply quickly with any 2xx status. The body is ignored. The plugin gives up after 2 seconds, never retries, and refuses redirects so the key can't follow one. At most 50 events wait at once; beyond that they are dropped.

## Development

```sh
npm ci
npm run build       # dist/; fails if the browser script reaches 3 KB gzipped
npm test            # builds, then tests dist/
npm run typecheck
npm run receiver    # prints what the CRM would get, on http://localhost:4555
```

`DELAY=5000` or `STATUS=500` makes the receiver imitate a slow or failing CRM. To try the plugin in a site, run `npm pack` here, install the `.tgz` in the site under the name `mdd-analytics`, run the receiver, and start the site with:

```sh
MDD_ANALYTICS_KEY=test MDD_ANALYTICS_URL=http://localhost:4555/ npm run dev
```

To release a version, see [RELEASING.md](https://github.com/pteal79/mdd-analytics/blob/main/RELEASING.md).

## Licence

[MIT](LICENSE)
