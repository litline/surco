import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton, LlIconButton } from '@litline/design/button';
import { LlCover, LlCoverTile } from '@litline/design/cover';
import { LlDialog } from '@litline/design/dialog';
import { LlGlyph } from '@litline/design/glyph';
import { LlIcon } from '@litline/design/icon';
import { LL_MENU } from '@litline/design/menu';
import { LlShelfAside } from '@litline/design/shelf';
import { LlTag, LlTagSet } from '@litline/design/tag';

import { AlbumType } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { coverUrl } from '@common/functions/cover-url.function';
import { JoinPipe } from '@common/pipes/join.pipe';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { labelOf } from '../../../../music/label-of.function';

import { ArtistDialog } from '../../catalog/components/artist-dialog/artist-dialog';
import { ISplit, SplitDialog } from '../../catalog/components/split-dialog/split-dialog';
import { imageError, pickImage } from '../../catalog/functions/pick-image.function';
import { CatalogStore } from '../../catalog/stores/catalog.store';
import { PlayerStore } from '../../player/player.store';
import { AlbumShelf } from '../components/album-shelf/album-shelf';
import { ArtistShelf } from '../components/artist-shelf/artist-shelf';
import { Nothing } from '../components/nothing/nothing';
import { PlayButtons } from '../components/play-buttons/play-buttons';
import { SongList } from '../components/song-list/song-list';
import { MusicStore } from '../music.store';

/** What the records of an artist can be chosen by */
const KINDS: Record<'albums' | 'compilations' | 'short', AlbumType[]> = {
    albums: ['album'],
    short: ['single', 'ep'],
    compilations: ['compilation'],
};
type Kind = keyof typeof KINDS;

/** Songs and records, until somebody asks for more */
const SONGS = 5;
const RECORDS = 12;

/** How to begin with an artist, its records, the ones that it signs with other names, the ones of others where it plays, and with whom */
@Component({
    selector: 'app-artist',
    imports: [
        ...LL_MENU,
        AlbumShelf,
        ArtistShelf,
        JoinPipe,
        LlButton,
        LlCover,
        LlCoverTile,
        LlGlyph,
        LlIcon,
        LlIconButton,
        LlShelfAside,
        LlTag,
        LlTagSet,
        Nothing,
        PlayButtons,
        RouterLink,
        SongList,
        TranslocoPipe,
    ],
    templateUrl: './artist.html',
    styleUrl: './artist.scss',
})
export class ArtistPage {
    private readonly api = inject(CommonTokens.API);
    private readonly catalog = inject(CatalogStore);
    private readonly dialog = inject(LlDialog);
    private readonly feedback = inject(FeedbackService);
    private readonly music = inject(MusicStore);

    protected readonly player = inject(PlayerStore);
    protected readonly coverUrl = coverUrl;
    protected readonly labelOf = labelOf;
    protected readonly session = inject(SessionStore);
    protected readonly working = signal(false);
    protected readonly artist = this.music.artist.data;
    protected readonly problem = this.music.artist.problem;
    /** Who it is with, inside of something bigger or the other way round */
    protected readonly people = computed(() => {
        const { groups = [], members = [] } = this.artist() ?? {};

        return [
            { kind: 'groups', artists: groups },
            { kind: 'members', artists: members },
        ].filter(({ artists }) => artists.length);
    });
    /** With only one record, whoever it is of has nothing to tell apart */
    protected readonly canSplit = computed(() => {
        const { records = [], appearsOn = [] } = this.artist() ?? {};

        return records.length + appearsOn.length > 1;
    });
    /** With nobody else, there is no one to cross */
    protected readonly companions = computed(() => this.artist()?.with.slice(0, 12) ?? []);

    private readonly id = computed(() => this.artist()?.id);
    /** Behind its name. The small one is enough: nobody sees more than its colours */
    protected readonly backdrop = computed(() => {
        const { photoId, records = [], appearsOn = [] } = this.artist() ?? {};

        return coverUrl(photoId ?? [...records, ...appearsOn].find(({ coverId }) => coverId)?.coverId, 'small');
    });

    // From one artist to another the screen is the same one: what was open is closed
    protected readonly everySong = linkedSignal({ source: this.id, computation: () => false });
    protected readonly songs = computed(() => {
        const songs = this.artist()?.top.songs ?? [];

        return { shown: this.everySong() ? songs : songs.slice(0, SONGS), more: songs.length > SONGS };
    });
    /** All of them, for who plays the first ones. Also the ones in the records of others */
    protected readonly whole = async () => {
        const id = this.id()!;
        // Without an answer, the ones that are here are enough
        const { songs } = await this.api.songs.list({ artists: [id] }, 'released').catch(() => ({ songs: [] }));

        return songs;
    };

    /** The ones that it has. With only one there is nothing to choose */
    protected readonly kinds = computed(() => {
        const { records = [] } = this.artist() ?? {};
        const kinds = (Object.keys(KINDS) as Kind[]).filter((kind) => records.some(({ type }) => KINDS[kind].includes(type)));

        return kinds.length > 1 ? [undefined, ...kinds] : [];
    });
    protected readonly kind = linkedSignal<string | undefined, Kind | undefined>({
        source: this.id,
        computation: () => undefined,
    });
    protected readonly everyRecord = linkedSignal({ source: () => [this.id(), this.kind()], computation: () => false });
    protected readonly records = computed(() => {
        const kind = this.kind();
        const records = (this.artist()?.records ?? []).filter(({ type }) => !kind || KINDS[kind].includes(type));

        return { shown: this.everyRecord() ? records : records.slice(0, RECORDS), count: records.length };
    });

    protected async changePhoto(id: string) {
        await this.work(async () => {
            const photo = await pickImage();

            if (photo) {
                await this.api.catalog.setPhoto(id, photo);
                await this.music.artist.load(id);
            }
        });
    }

    /** How it is called and who else it is */
    protected async changeNames(id: string) {
        await this.work(async () => {
            const [data] = await Promise.all([this.api.catalog.artist(id), this.catalog.loadVocabulary()]);
            const { closed } = this.dialog.open<boolean>(ArtistDialog, { data });

            if (await firstValueFrom(closed, { defaultValue: undefined })) {
                await this.music.artist.load(id);
            }
        });
    }

    /** Some of its records are of another one with the same name */
    protected async split(id: string) {
        await this.work(async () => {
            const [data] = await Promise.all([this.api.catalog.artist(id), this.catalog.loadVocabulary()]);
            const { closed } = this.dialog.open<ISplit>(SplitDialog, { data });
            const done = await firstValueFrom(closed, { defaultValue: undefined });

            if (done) {
                const { id: from, label: name, albums } = done;

                await this.music.artist.load(id);
                this.feedback.done('split.done', { name, count: albums.length }, () => {
                    void this.work(async () => {
                        await this.api.catalog.split(from, { to: { id }, albums });
                        await this.music.artist.load(id);
                    });
                });
            }
        });
    }

    private async work(work: () => Promise<void>) {
        this.working.set(true);
        await this.feedback.attempt(work, imageError);
        this.working.set(false);
    }
}
