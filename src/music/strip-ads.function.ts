/** `www.site.com` and `http://…`, with what is around them. `Myspiz.com` is also a title: it stays */
const SITE = /\s*[-–—|]?\s*[([]?\s*(?:https?:\/\/|www\.)[^\s)\]]+\s*[)\]]?/gi;
/** Only when there is nothing else in the brackets: `(Audio)`, but not `(Audio de mi madre)` */
const VIDEO =
    /\s*[([]\s*(?:(?:official|oficial|music|musical|lyrics?|letra|v[ií]deo\s?clip|v[ií]deo|clip|audio|visuali[sz]er|hd|hq|4k|royalty[\s-]free|(?:no|non)[\s-]copyright|copyright[\s-]free)\b[\s,/-]*)+[)\]]/gi;
const VIDEO_BEHIND =
    /\s*[-–—|]?\s*\b(?:official\s+(?:music\s+|lyrics?\s+)?(?:video|audio)|v[ií]deo(?:\s?clip)?\s+oficial)\s*$/i;
/** What programs write when they do not know it */
const NOTHING =
    /^(?:not recognized|desconocid[oa]|unknown(?: (?:artist|album))?|(?:artista|[aá]lbum) desconocido|replay music \d{4}-\d{2}-\d{2})$/i;

export const stripSites = (text: string) => text.replace(SITE, '').trim();

/** Of a title. One that is nothing but an ad is still a title */
export const stripAds = (title: string) =>
    stripSites(title).replace(VIDEO, '').replace(VIDEO_BEHIND, '').trim() || title;

/** Of an artist or a record. Nothing, when it does not say anything */
export function toName(text?: string): string | undefined {
    const name = stripSites(text ?? '');

    return NOTHING.test(name) ? undefined : name || undefined;
}
