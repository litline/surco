import { IPattern, ISongText } from './cleaning.interface';
import { keyOf } from './key-of.function';
import { splitArtists } from './split-artists.function';

/** In the languages of Surco */
const FIELDS: Record<string, keyof ISongText> = {
    ...{ artista: 'artists', artist: 'artists', titulo: 'title', title: 'title', pista: 'track', track: 'track' },
    ...{ disco: 'disc', disc: 'disc', ano: 'year', año: 'year', year: 'year' },
};
const NUMBERS = { disc: '\\d{1,2}', track: '\\d{1,3}', year: '\\d{4}' };
const PLACE = /%([^%\s]+)%/;

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');

/** `%pista%. %artista% - %título%`. Any other name, as `%nada%`, is something that is not wanted */
export function toReader({ text }: IPattern): ((from: string) => Partial<ISongText> | undefined) | undefined {
    const fields: (keyof ISongText | undefined)[] = [];
    const source = text
        .trim()
        .split(PLACE)
        // The odd ones are the names
        .map((piece, index) => {
            if (index % 2 === 0) {
                return escape(piece);
            }

            const field = FIELDS[keyOf(piece)];

            fields.push(field);

            return `(${field && field in NUMBERS ? NUMBERS[field as keyof typeof NUMBERS] : '.+?'})`;
        })
        .join('');

    if (!fields.some(Boolean)) {
        return undefined;
    }

    const whole = new RegExp(`^\\s*${source}\\s*$`, 'i');

    return (from) => {
        const found = whole.exec(from);

        return (
            found &&
            Object.fromEntries(
                fields.flatMap((field, index) => {
                    const value = found[index + 1].trim();

                    return field
                        ? [[field, field === 'artists' ? splitArtists([value]) : field in NUMBERS ? Number(value) : value]]
                        : [];
                }),
            )
        ) || undefined;
    };
}
