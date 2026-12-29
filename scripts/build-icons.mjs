/**
 * The font of the icons, only with the ones that Surco uses: whole, it is 1.5 MB, more than everything else that a screen
 * needs. Google Fonts cuts it, and it is the same one that `@litline/design` has. What this makes is in the repository:
 * it only has to be done again with another icon, and a test says when.
 *
 *   npm run build:icons
 */
import { writeFileSync } from 'node:fs';

import { usedIcons } from './used-icons.mjs';

// Without the name of a browser it gives an older format
const headers = { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' };
const icons = usedIcons();

async function get(url) {
    const response = await fetch(url, { headers });

    if (!response.ok) {
        // With a name that is not of an icon, it refuses all of them
        throw new Error(`${response.status} ${url}`);
    }

    return response;
}

const css = await (
    await get(
        `https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:wght,FILL@200..500,0..1&icon_names=${icons.join()}`,
    )
).text();
const [, url] = /url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\) format\('woff2'\)/.exec(css) ?? [];

if (!url) {
    throw new Error('Google Fonts answers something else');
}

const font = Buffer.from(await (await get(url)).arrayBuffer());

writeFileSync('src/fonts/icons.woff2', font);
writeFileSync('src/fonts/icons.json', `${JSON.stringify(icons, null, 4)}\n`);
console.log(`${icons.length} icons, ${(font.length / 1000).toFixed(0)} kB`);
