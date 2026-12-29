import { IAlbumDraft } from '../../../../music/album-draft.interface';
import { findPieces, IPiece } from '../../../../music/find-pieces.function';
import { findTwins, ITwin, twinsOf } from '../../../../music/find-twins.function';
import { findWarnings, WarningCode } from '../../../../music/find-warnings.function';
import { People } from '../../../../music/people.class';

import { findMistakes } from './album-form.function';

export interface IDraftWarning {
    code: WarningCode | 'cover' | 'icon' | 'mistakes' | 'pieces' | 'stranger' | 'twins' | 'unsure';
    what: string;
}

interface IChecked extends IPiece {
    album: IAlbumDraft;
    cover?: unknown;
    /** The images that were found, and whether each one can be its cover */
    covers: { sure: boolean; icon?: boolean }[];
}

export interface ICheckedDraft {
    warnings: IDraftWarning[];
    twins: ITwin[];
}

/** What there is to look at in each record, also by comparing it with the rest. By its key */
export function checkDrafts<T extends IChecked>(drafts: T[], people: People) {
    const twins = findTwins(
        drafts.map(({ album }) => album),
        people.names,
    );
    const groups = findPieces(drafts);
    const checked = new Map(
        drafts.map((draft): [string, ICheckedDraft] => {
            const own = twinsOf(draft.album, twins);
            const pieces = groups.find((group) => group.includes(draft));
            const icon = !draft.cover && draft.covers.some((one) => one.icon);

            return [
                draft.key,
                {
                    twins: own,
                    warnings: [
                        // It can not be saved until somebody writes it
                        ...(findMistakes(draft.album).length ? [{ code: 'mistakes' as const, what: '' }] : []),
                        ...(pieces
                            ? [{ code: 'pieces' as const, what: pieces.map(({ album }) => album.title).join(', ') }]
                            : []),
                        ...people.doubts(draft.album).map(({ name, state }) => ({ code: state as 'stranger' | 'unsure', what: name })),
                        ...own.map(({ name, like }) => ({ code: 'twins' as const, what: `${name} → ${like}` })),
                        ...(draft.cover ? [] : [{ code: icon ? ('icon' as const) : ('cover' as const), what: '' }]),
                        ...findWarnings(draft.album),
                    ],
                },
            ];
        }),
    );

    return { checked, groups };
}
