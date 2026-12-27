// Copies ../web to ./site for the hosted version. The relay is on the same address as the site.
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
rmSync(at('site'), { recursive: true, force: true });
cpSync(at('../web'), at('site'), { recursive: true });
rmSync(at('site/setup.html')); // only for the Raspberry Pi
// A public address always moves to https, which location and full privacy need. Local copies stay as they are.
const secure = "if(location.protocol=='http:'&&!/^(localhost|[\\d.]+|\\[.*|[^.]+|.*\\.local)$/.test(location.hostname))location.replace('https:'+location.href.slice(5));\n";
writeFileSync(at('site/config.js'), secure + 'window.BOARD_RELAY=location.origin;\n');
writeFileSync(at('site/host.js'), ''); // present so browsers do not ask the Worker for it
// The pages load only their own scripts. no-transform keeps the host from adding any, such as visitor statistics.
writeFileSync(at('site/_headers'), `/*
  Cache-Control: public, max-age=0, must-revalidate, no-transform
  X-Content-Type-Options: nosniff
  X-Frame-Options: SAMEORIGIN
  Referrer-Policy: strict-origin-when-cross-origin
`);

// SKYBOX_PREVIEW=https://address builds the public example: a five-minute preview, and a picture when the link is shared.
const site = process.env.SKYBOX_PREVIEW;
if (site) {
  writeFileSync(at('site/config.js'), `${secure}window.BOARD_RELAY=location.origin;window.SKYBOX_PREVIEW=true;\n`);
  cpSync(at('../docs/card.png'), at('site/card.png'));
  const about = 'See the real planes over your town and the score of the big game. Free, and yours to run on any screen.';
  const tags = `<meta name=description content="${about}"><meta property=og:type content=website><meta property=og:title content="Skybox: what’s flying over your house?"><meta property=og:description content="${about}"><meta property=og:url content="${site}/"><meta property=og:image content="${site}/card.png"><meta property=og:image:width content=1200><meta property=og:image:height content=630><meta property=og:image:alt content="The Skybox board showing a plane overhead"><meta name=twitter:card content=summary_large_image>`;
  for (const page of ['index.html', 'start.html', 'get.html', 'design.html']) {
    const html = readFileSync(at(`site/${page}`), 'utf8');
    if (!html.includes('<title>')) throw new Error(`${page} has no title`);
    writeFileSync(at(`site/${page}`), html.replace('<title>', `${tags}<title>`));
  }
}
