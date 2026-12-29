import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlBadge } from '@litline/design/badge';
import { LlButton, LlIconButton } from '@litline/design/button';
import { LlGlyph } from '@litline/design/glyph';
import { LlIcon } from '@litline/design/icon';
import { LL_MENU } from '@litline/design/menu';

import { AlbumOrder, CatalogTrack } from '@package';

import { AlbumCover } from '@common/components/album-cover/album-cover';
import { FeedbackService } from '@common/services/feedback.service';

import { IAlbumDraft, ISongDraft } from '../../../../music/album-draft.interface';
import { labelOf } from '../../../../music/label-of.function';

import { AlbumEditor } from '../components/album-editor/album-editor';
import { TagSuggestion } from '../components/tag-suggestion/tag-suggestion';
import { UploadState } from '../components/upload-state/upload-state';
import { findMistakes, toDraft, toUpdate } from '../functions/album-form.function';
import { completeLabels, ILabels, lacksLabels } from '../functions/complete-labels.function';
import { pickFiles } from '../functions/pick-files.function';
import { imageError } from '../functions/pick-image.function';
import { shrinkCover } from '../functions/shrink-cover.function';
import { CatalogStore } from '../stores/catalog.store';
import { UploadsStore } from '../stores/uploads.store';

const COLORS = { draft: 'info', published: 'success', withdrawn: 'warning', trashed: 'error' } as const;

/** One record: what is written about it, its songs, and who can see it */
@Component({
    selector: 'app-catalog-album',
    imports: [
        ...LL_MENU,
        AlbumCover,
        AlbumEditor,
        LlAlert,
        LlBadge,
        LlButton,
        LlGlyph,
        LlIcon,
        LlIconButton,
        RouterLink,
        TagSuggestion,
        TranslocoPipe,
        UploadState,
    ],
    templateUrl: './album.html',
    styleUrl: './album.scss',
})
export class CatalogAlbumPage {
    private readonly feedback = inject(FeedbackService);
    private readonly router = inject(Router);
    private readonly uploads = inject(UploadsStore);

    protected readonly catalog = inject(CatalogStore);
    protected readonly album = this.catalog.album;
    protected readonly colors = COLORS;
    protected readonly labelOf = labelOf;
    protected readonly working = signal(false);
    protected readonly checked = signal(false);
    /** What is written and not saved */
    private readonly written = linkedSignal<string | undefined, IAlbumDraft | undefined>({
        source: () => this.album()?.id,
        computation: () => undefined,
    });
    protected readonly draft = computed(() => {
        const album = this.album();

        return this.written() ?? (album && toDraft(album));
    });
    protected readonly changed = computed(() => !!this.written());
    /** In the trash it is only read */
    protected readonly trashed = computed(() => this.album()?.state === 'trashed');
    /** Once everything is written there is nothing to ask */
    protected readonly canSuggest = computed(
        () => this.catalog.vocabulary().suggestions && !this.trashed() && lacksLabels(this.draft()!),
    );
    private readonly tracks = computed(() => new Map(this.album()?.songs.map((song) => [song.id, song])));

    protected trackOf({ key }: ISongDraft): CatalogTrack | undefined {
        return this.tracks().get(key);
    }

    protected write(album: IAlbumDraft) {
        this.written.set(album);
    }

    /** As if it was written by hand: it is still not saved */
    protected complete(labels: ILabels) {
        this.written.set(completeLabels(this.draft()!, labels));
    }

    protected undo() {
        this.written.set(undefined);
        this.checked.set(false);
    }

    protected async save() {
        const [album, written] = [this.album()!, this.written()];

        if (!written) {
            return true;
        }

        this.checked.set(true);

        if (findMistakes(written).length) {
            return false;
        }

        return this.work(async () => {
            await this.catalog.update(album.id, toUpdate(written, this.catalog.people()));
            this.undo();
        });
    }

    /** What was being written goes first: nobody publishes something else than what is on the screen */
    protected async setState(state: AlbumOrder) {
        const { id, title } = this.album()!;

        if (state === 'trashed' && !(await this.feedback.confirm('album.trash', { title }))) {
            return;
        }

        if (state === 'published' && !(await this.save())) {
            return;
        }

        await this.work(
            async () => {
            const album = await this.catalog.setState(id, state);

            if (state === 'trashed' && !album.error) {
                await this.router.navigate(['/catalog']);
            }
            },
            (error) => ((error as { code?: string }).code === 'ARTIST_UNSURE' ? 'album.unsure' : 'error'),
        );
    }

    protected async pickCover() {
        const [image] = await pickFiles({ accept: 'image/*', multiple: false });
        const { id, title } = this.album()!;

        if (image) {
            await this.work(
                async () => {
                    const images = await shrinkCover(image.file);

                    await this.catalog.setCover(id, {
                        ...images,
                        fileId: await this.uploads.uploadCover(image.file, title),
                    });
                },
                imageError,
            );
        }
    }

    protected withdraw({ id, state }: CatalogTrack) {
        return this.work(() => this.catalog.withdrawTrack(id, state !== 'withdrawn'));
    }

    protected async delete({ id, state }: CatalogTrack) {
        const [record, written] = [this.album()!.id, this.written()];
        // It comes back as it was, unless that would show others that nobody has published
        const publish = state === 'published' && !this.album()!.unpublished;

        if (await this.work(() => this.catalog.deleteFile(id))) {
            if (written) {
                this.written.set({ ...written, songs: written.songs.filter(({ key }) => key !== id) });
            }

            this.feedback.done('catalog.trashed', {}, () => {
                void this.feedback.attempt(async () => {
                    await this.catalog.restoreFile(id);
                    await this.catalog.refreshAlbum();

                    if (publish) {
                        await this.catalog.setState(record, 'published');
                    }
                });
            });
        }
    }

    protected refresh() {
        return this.work(() => this.catalog.refreshAlbum());
    }

    private async work(work: () => Promise<unknown>, keyOf?: (error: unknown) => string) {
        this.working.set(true);

        const done = await this.feedback.attempt(work, keyOf);

        this.working.set(false);

        return done;
    }
}
