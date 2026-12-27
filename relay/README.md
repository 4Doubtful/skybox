# Website and relay

A web page cannot read the plane and score feeds directly, so this small Cloudflare Worker fetches them. It also serves the website from the same address. Run these from the top folder of the project, not from `relay`.

```bash
npm install
npm test
npx wrangler dev      # try it at http://localhost:8787
npx wrangler login    # opens a browser page to approve
npx wrangler deploy
```

It only talks to four fixed services: adsb.lol, ESPN, the US Census geocoder and OpenStreetMap. Answers are cached briefly and shared between visitors. Plane positions are moved along their heading between refreshes and dropped after three minutes. The code does not log addresses or coordinates.

**Room on the free plan:** Cloudflare's free plan has a daily request limit, 100,000 at the time of writing ([limits](https://developers.cloudflare.com/workers/platform/limits/)). Planes are checked once a minute, scores once a minute during games and every 5 minutes otherwise. Nothing is fetched at night or while the page is hidden. Past the limit, the board says it is busy and asks only every 10 minutes until the limit resets at midnight UTC.

**Planes:** adsb.lol allows 500 requests a day without a key. The Worker fetches wide areas and shares each one between everyone in it, so cost depends on how many areas are in use, not how many people. For a public site, get a key from [adsb.lol](https://adsb.lol/docs/open-data/api) and add it with `npx wrangler secret put ADSB_KEY`. The Worker then paces itself to make the daily allowance last.
