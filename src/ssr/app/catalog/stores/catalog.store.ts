import { computed, inject, Injectable, signal } from '@angular/core';

import { AlbumOrder, AlbumUpdate, Catalog, CatalogAlbumDetail, CoverWrite, EditionQuery, Vocabulary } from '@package';

import { keyOf } from '../../../../music/key-of.function';
import { labelOf } from '../../../../music/label-of.function';
import { IPerson, People } from '../../../../music/people.class';

import { CommonTokens } from '@common/common.tokens';
import { onceRendered } from '@common/functions/once-rendered.function';

import { toDraft, toUpdate } from '../functions/album-form.function';
import { completeLabels, ILabels } from '../functions/complete-labels.function';

/** ms */
const SOON = 2000;
const NO_WORDS: Vocabulary = { artists: [], aliases: [], people: [], genres: [], moods: [], tags: [], suggestions: false };

/** The records as who keeps them sees them */
@Injectable({ providedIn: 'root' })
export class CatalogStore {
    private readonly api = inject(CommonTokens.API);
    private readonly all = signal<Catalog | undefined>(undefined);
    private readonly one = signal<CatalogAlbumDetail | undefined>(undefined);
    private readonly known = signal<Vocabulary>(NO_WORDS);
    private readonly others = signal<IPerson[]>([]);
    private readonly wrong = signal<'error' | 'missing' | undefined>(undefined);

    private soon?: ReturnType<typeof setTimeout>;

    private readonly first = onceRendered('CATALOG', () => this.api.catalog.get());
    private readonly firstOne = onceRendered('CATALOG_ALBUM', (id: string) => this.api.catalog.album(id));
    private readonly firstWords = onceRendered('VOCABULARY', () => this.api.catalog.vocabulary());

    public readonly albums = computed(() => this.all()?.albums ?? []);
    public readonly loose = computed(() => this.all()?.loose ?? []);
    public readonly trash = computed(() => this.all()?.trash ?? []);
    public readonly used = computed(() => this.all()?.used ?? 0);
    /** What Vitral says that is left, if it says it */
    public readonly space = computed(() => this.all()?.space);
    public readonly unfinished = computed(() => this.all()?.unfinished ?? 0);
    /** Records with songs that lack something for the recommendations. First, the ones that people can listen to */
    public readonly unlabelled = computed(() =>
        this.albums()
            .filter(({ state, unlabelled }) => unlabelled && state !== 'trashed')
            .sort((one, other) => Number(other.state === 'published') - Number(one.state === 'published')),
    );
    /** The one that is open */
    public readonly album = this.one.asReadonly();
    public readonly vocabulary = this.known.asReadonly();
    /** The artists, also the ones that are going to be created with the name of another one */
    public readonly people = computed(() => {
        const there = this.known().people;
        const labels = new Set(there.map((one) => keyOf(labelOf(one))));

        return new People([...there, ...this.others().filter((one) => !labels.has(keyOf(labelOf(one))))]);
    });
    /** How they are written, and what else they are called */
    public readonly artistNames = computed(() => this.people().names);
    /** Why there is nothing on the screen */
    public readonly failure = this.wrong.asReadonly();

    public load() {
        return this.attempt(async () => this.all.set(await this.first()));
    }

    public loadAlbum(id: string) {
        this.one.set(undefined);

        return this.attempt(async () => this.one.set(await this.firstOne(id)));
    }

    /** Only to suggest: without it, everything else works */
    public async loadVocabulary() {
        this.known.set(await this.firstWords().catch(() => NO_WORDS));
    }

    /** One more with a name that others already have. It is created with the first record that has it */
    public addNamesake(name: string, detail: string) {
        this.others.update((others) => [...others, { name, detail, albums: 0, songs: 0 }]);

        return labelOf({ name, detail });
    }

    public async refresh() {
        this.all.set(await this.api.catalog.get());
    }

    /** What is open, as it is now. Songs arrive, and Vitral may have been down */
    public async refreshAlbum() {
        const id = this.one()?.id;

        if (id) {
            this.show(await this.api.catalog.album(id));
        }
    }

    /** A file has arrived. Several may do it at once, and each one takes some space and can finish a record */
    public refreshSoon() {
        this.soon ??= setTimeout(() => {
            this.soon = undefined;
            Promise.all([this.refreshAlbum(), this.refresh()]).catch(() => {});
        }, SOON);
    }

    /** Compares Surco with Vitral, and shows what has changed */
    public async check() {
        await this.api.catalog.check();
        await this.refresh();
    }

    public async update(id: string, changes: AlbumUpdate) {
        this.show(await this.api.catalog.update(id, changes));
    }

    /** What is said outside of a record. Nothing is changed */
    public async suggestionFor(id: string) {
        return (await this.api.catalog.suggestion(id)).suggestion;
    }

    /** The one of MusicBrainz that is most like this record, that may not be here yet */
    public async editionOf(album: EditionQuery) {
        return (await this.api.catalog.edition(album)).edition;
    }

    /** Completes what is not written in a record that may not be open, and shows it as it is */
    public async complete(id: string, labels: ILabels) {
        const album = await this.api.catalog.update(
            id,
            toUpdate(completeLabels(toDraft(await this.api.catalog.album(id)), labels), this.people()),
        );

        this.show(album);
        this.all.update((all) => all && { ...all, albums: all.albums.map((one) => (one.id === id ? album : one)) });

        return album;
    }

    public async setState(id: string, state: AlbumOrder) {
        const album = await this.api.catalog.setState(id, state);

        this.show(album);

        return album;
    }

    public async setCover(id: string, cover: CoverWrite) {
        this.show(await this.api.catalog.setCover(id, cover));
    }

    public async withdrawTrack(id: string, withdrawn: boolean) {
        await this.api.catalog.withdrawTrack(id, withdrawn);
        await this.refreshAlbum();
    }

    public async deleteFile(id: string) {
        await this.api.catalog.deleteFile(id);
        await Promise.all([this.refreshAlbum(), this.refresh()]);
    }

    public async restoreFile(id: string) {
        await this.api.catalog.restoreFile(id);
        await this.refresh();
    }

    /** Only when it is still the one that is open */
    private show(album: CatalogAlbumDetail) {
        this.one.update((one) => (one?.id === album.id ? album : one));
    }

    private async attempt(work: () => Promise<void>) {
        this.wrong.set(undefined);

        try {
            await work();
        } catch (error) {
            this.wrong.set((error as { status?: number }).status === 404 ? 'missing' : 'error');
        }
    }
}
