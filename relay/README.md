# Website and relay

A web page cannot read the plane and score feeds directly, so this small Cloudflare Worker fetches them. It also serves the website from the same address. Run these from the top folder of the project, not from `relay`.

```bash
npm install
npm test
npx wrangler dev      # try it at http://localhost:8787
npx wrangler login    # opens a browser page to approve
npx wrangler deploy
```

It only talks to four fixed services: adsb.lol, ESPN, the US Census geocoder and OpenStreetMap. Answers are cached briefly and shared between visitors. Plane positions are never served stale. The code does not log addresses or coordinates.

**Room on the free plan:** Cloudflare's free plan has a daily request limit, 100,000 at the time of writing ([limits](https://developers.cloudflare.com/workers/platform/limits/)). Planes are checked once a minute, scores once a minute during games and every 5 minutes otherwise. Nothing is fetched at night or while the page is hidden. Past the limit, the board says it is busy and asks only every 10 minutes until the limit resets at midnight UTC.

Not tested yet: a real deployment, and whether adsb.lol limits requests coming from Cloudflare's shared addresses.
