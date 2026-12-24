# Website and relay

A web page cannot read the plane and score feeds directly, so this small Cloudflare Worker fetches them. It also serves the website from the same address.

```bash
npm install
npm test
npx wrangler dev      # try it at http://localhost:8787
npx wrangler login    # opens a browser page to approve
npx wrangler deploy
```

It only talks to four fixed services: adsb.lol, ESPN, the US Census geocoder and OpenStreetMap. Answers are cached briefly and shared between visitors. Plane positions are never served stale. The code does not log addresses or coordinates.

**Room on the free plan:** Cloudflare's free plan has a daily request limit, 100,000 at the time of writing ([limits](https://developers.cloudflare.com/workers/platform/limits/)). One screen left on all day asks for about 2,700 to 4,600 things, depending on how long games are on, so expect roughly 20 to 35 screens running all day. Nothing is fetched at night or while the page is hidden.

Not tested yet: a real deployment, and whether adsb.lol limits requests coming from Cloudflare's shared addresses.
