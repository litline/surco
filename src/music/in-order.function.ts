import { ISongDraft } from './album-draft.interface';

export const inOrder = (a: ISongDraft, b: ISongDraft) =>
    a.disc - b.disc ||
    (a.track ?? Infinity) - (b.track ?? Infinity) ||
    a.fileName.localeCompare(b.fileName, undefined, { numeric: true }) ||
    0;
