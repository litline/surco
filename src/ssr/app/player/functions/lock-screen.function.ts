import { Song } from '@package';

import { coverUrl } from '@common/functions/cover-url.function';

export interface ILockScreenActions {
    play(): void;
    pause(): void;
    previous(): void;
    next(): void;
    seek(seconds: number): void;
}

/** The buttons of the lock screen, of the headphones and of the keyboard */
export function listenToLockScreen(session: MediaSession | undefined, actions: ILockScreenActions) {
    const on = (action: MediaSessionAction, work: MediaSessionActionHandler) => {
        try {
            session?.setActionHandler(action, work);
        } catch {
            // This browser does not have this button
        }
    };

    on('play', () => actions.play());
    on('pause', () => actions.pause());
    on('previoustrack', () => actions.previous());
    on('nexttrack', () => actions.next());
    on('seekto', ({ seekTime }) => seekTime !== undefined && actions.seek(seekTime));
}

/** What is playing, for whoever looks at the phone without opening it */
export function showInLockScreen(session: MediaSession | undefined, { title, artists, album }: Song, origin: string) {
    if (session && typeof MediaMetadata !== 'undefined') {
        session.metadata = new MediaMetadata({
            title,
            artist: artists.map(({ name }) => name).join(', '),
            album: album.title,
            artwork: album.coverId
                ? (['small', 'large'] as const).map((size) => ({
                      src: `${origin}${coverUrl(album.coverId, size)}`,
                      sizes: size === 'small' ? '96x96' : '512x512',
                      type: 'image/webp',
                  }))
                : [],
        });
    }
}

/** Where it is. The lock screen goes on counting by itself */
export function placeInLockScreen(session: MediaSession | undefined, position: number, duration: number) {
    if (duration > 0 && Number.isFinite(duration)) {
        session?.setPositionState?.({ duration, position: Math.min(position, duration), playbackRate: 1 });
    }
}
