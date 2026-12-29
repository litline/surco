import { IQuality } from './song-facts.interface';

const join = (...texts: (string | undefined | 0)[]) => texts.filter(Boolean).join(' · ');
const khzOf = (khz: number) => `${khz.toLocaleString()} kHz`;

/** `MP3 · 128 kbps · 44,1 kHz` */
export const sayQuality = ({ format, kbps, khz }: IQuality) => join(format, kbps && `${kbps} kbps`, khz && khzOf(khz));

/** Of a whole record: `MP3 · 128-320 kbps · 44,1 kHz` */
export function sayQualities(songs: { quality?: IQuality }[]): string {
    const all = songs.flatMap(({ quality }) => quality ?? []);
    const rates = all.flatMap(({ kbps }) => kbps ?? []);
    const [least, most] = [Math.min(...rates), Math.max(...rates)];
    const each = <T>(values: T[]) => [...new Set(values)];

    return join(
        each(all.flatMap(({ format }) => format ?? [])).join(', '),
        rates.length ? `${least === most ? least : `${least}-${most}`} kbps` : '',
        each(all.flatMap(({ khz }) => khz ?? []))
            .sort((one, other) => one - other)
            .map(khzOf)
            .join(', '),
    );
}
