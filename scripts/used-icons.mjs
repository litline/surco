import { globSync, readFileSync } from 'node:fs';

const FROM = ['src/ssr/**/*.{html,ts}', 'node_modules/@litline/design/fesm2022/*.mjs'];
const NAME = /^[a-z][a-z0-9_]+$/;

/** The words between quotes, except what is only compared, and how Angular calls an input */
const quoted = (text) =>
    [...text.matchAll(/(?<![=!]== ?|Name: ?)(['"`])([a-z][a-z0-9_]+)\1/g)].map(([, , word]) => word);
const inTemplate = (text) => (NAME.test(text.trim()) ? [text.trim()] : quoted(text));

/** The ones that some code asks for: in a `<ll-icon>`, in an `icon="…"`, and in what is called `icon`, `…Icon` or `…_ICONS` */
export function iconsIn(code) {
    return [
        ...[...code.matchAll(/<ll-icon\b[^>]*>([^<]*)</g)].flatMap(([, text]) => inTemplate(text)),
        ...[...code.matchAll(/\sicon="([^"]*)"/g)].flatMap(([, text]) => inTemplate(text)),
        ...[...code.matchAll(/\[icon\]="([^"]*)"/g)].flatMap(([, text]) => quoted(text)),
        ...[...code.matchAll(/(?:\bicon|\w+Icon|_ICONS)(?:: | = )([^;}]*)/g)].flatMap(([, text]) =>
            // A list of them is whole. In any other place, what comes after is of another thing
            quoted(text.startsWith('{') ? text : text.split(/,\s*\w+:/)[0]),
        ),
    ];
}

/** All the ones of the screens, and of the components of `@litline/design` */
export function usedIcons() {
    const files = globSync(FROM).filter((file) => !file.endsWith('.spec.ts'));

    return [...new Set(files.flatMap((file) => iconsIn(readFileSync(file, 'utf8'))))].sort();
}
