import en from '../ssr/app/i18n/en.json';
import es from '../ssr/app/i18n/es.json';

type Params = Record<string, number | string>;
export type Say = (key: string, params?: Params) => string;

/** The same texts as the screens */
export const getSay = (language = ''): Say => {
    const texts: unknown = /^es/i.test(language) ? es : en;

    return (key, params = {}) => {
        const text = key
            .split('.')
            .reduce<unknown>((place, name) => (place as Record<string, unknown> | undefined)?.[name], texts);

        return String(text ?? key).replace(/{{\s*(\w+)\s*}}/g, (_, name: string) => String(params[name] ?? ''));
    };
};
