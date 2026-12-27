// Copies ../web to ./site for the hosted version. The relay is on the same address as the site.
import { cpSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
rmSync(at('site'), { recursive: true, force: true });
cpSync(at('../web'), at('site'), { recursive: true });
rmSync(at('site/setup.html')); // only for the Raspberry Pi
// A public address always moves to https, which location and full privacy need. Local copies stay as they are.
const secure = "if(location.protocol=='http:'&&!/^(localhost|[\\d.]+|\\[.*|[^.]+|.*\\.local)$/.test(location.hostname))location.replace('https:'+location.href.slice(5));\n";
writeFileSync(at('site/config.js'), secure + 'window.BOARD_RELAY=location.origin;\n');
writeFileSync(at('site/host.js'), ''); // present so browsers do not ask the Worker for it
