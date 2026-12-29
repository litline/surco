import { looseKeyOf } from '../../../music/key-of.function';

/** `El patio (Remastered 2003)` is `El patio`, and `Deluxe Edition` is not a part of a name either */
const EDITION = /\s*[([][^)\]]*[)\]]\s*$|\s+-\s+(?:[^-]*\b(?:remaster(?:ed|izado)?|version|versión|edition|edición|live|directo)\b[^-]*)$/iu;

export const withoutEdition = (title: string) => title.replace(EDITION, '').trim() || title;

/** Written in another way, but the same */
export const isSameName = (one: string, other: string) => looseKeyOf(one) === looseKeyOf(other) && looseKeyOf(one) !== '';

export const isSameTitle = (one: string, other: string) =>
    isSameName(one, other) || isSameName(withoutEdition(one), withoutEdition(other));
