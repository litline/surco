import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton, LlIconButton } from '@litline/design/button';
import { LlCheckbox } from '@litline/design/checkbox';
import { LlDroppedFile, LlDropTarget } from '@litline/design/dropzone';
import { LlGlyph } from '@litline/design/glyph';
import { LlIcon } from '@litline/design/icon';
import { LL_MENU } from '@litline/design/menu';
import { LlProgressBar } from '@litline/design/progress-bar';

import { AlbumCover } from '@common/components/album-cover/album-cover';
import { BytesPipe } from '@common/pipes/bytes.pipe';
import { JoinPipe } from '@common/pipes/join.pipe';
import { FeedbackService } from '@common/services/feedback.service';

import { ICleaning } from '../../../../music/cleaning.interface';
import { findWarnings } from '../../../../music/find-warnings.function';

import { AlbumEditor } from '../components/album-editor/album-editor';
import { UploadState } from '../components/upload-state/upload-state';
import { folderOf, IPicked, pickFiles } from '../functions/pick-files.function';
import { CatalogStore } from '../stores/catalog.store';
import { canChange, IDraft, UploadsStore } from '../stores/uploads.store';

/** The ones that the user can solve, or has to know */
const FAILURES = ['mistakes', 'QUOTA_EXCEEDED', 'STORAGE_FULL', 'FILE_TOO_LARGE', 'SONG_IN_USE', 'IN_TRASH'];

/** Chooses music, looks at the records that come out of it, and saves them. Meanwhile, it goes up */
@Component({
    selector: 'app-upload',
    imports: [
        ...LL_MENU,
        AlbumCover,
        AlbumEditor,
        BytesPipe,
        JoinPipe,
        LlAlert,
        LlButton,
        LlCheckbox,
        LlDropTarget,
        LlGlyph,
        LlIcon,
        LlIconButton,
        LlProgressBar,
        RouterLink,
        TranslocoPipe,
        UploadState,
    ],
    templateUrl: './upload.html',
    styleUrl: './upload.scss',
    host: { '(window:appdrag)': 'dragInApp($event)' },
})
export class UploadPage {
    private readonly feedback = inject(FeedbackService);

    protected readonly catalog = inject(CatalogStore);
    protected readonly uploads = inject(UploadsStore);
    /** The one that is being written */
    protected readonly open = signal<string | undefined>(undefined);
    protected readonly savingAll = signal(false);
    /** Something is being dragged over the app of Linux */
    protected readonly over = signal(false);
    protected readonly rows = computed(() =>
        this.uploads.drafts().map((draft) => ({
            ...draft,
            warnings: findWarnings(draft.album).length + (draft.cover ? 0 : 1),
            problem: draft.failure && (FAILURES.includes(draft.failure) ? draft.failure : 'UNKNOWN'),
        })),
    );

    protected async pick(folder: boolean) {
        await this.add(await pickFiles({ folder }));
    }

    protected drop(files: LlDroppedFile[]) {
        return this.add(files.map(({ file, path }) => ({ file, path: folderOf(path) })));
    }

    /** In the app of Linux nothing arrives with what is left: the app says it, and gives it to whoever asks for a folder */
    protected async dragInApp(event: Event) {
        const { detail } = event as CustomEvent<'over' | 'out' | 'drop'>;
        const free = !this.uploads.reading();

        this.over.set(free && detail === 'over');

        if (free && detail === 'drop') {
            // Now, and not later: it is only given while it is told
            await this.pick(true);
        }
    }

    protected toggle(key: string) {
        this.open.update((open) => (open === key ? undefined : key));
    }

    protected async pickCover(key: string) {
        const [image] = await pickFiles({ accept: 'image/*', multiple: false });

        if (image) {
            await this.uploads.setCover(key, image.file);
        }
    }

    protected cleanAll(cleaning: ICleaning) {
        this.feedback.done('editor.clean.allDone', {}, this.uploads.cleanAll(cleaning));
    }

    /** The other records where a song of this one can go */
    protected othersOf(draft: IDraft) {
        return canChange(draft) ? this.uploads.drafts().filter((one) => one.key !== draft.key && canChange(one)) : [];
    }

    protected moveSong(from: string, song: string, to: string) {
        this.uploads.moveSong(from, song, to);

        // It was the last one: what there is to look at is where it went
        if (!this.uploads.drafts().some(({ key }) => key === from)) {
            this.open.set(to);
        }
    }

    protected async save({ key }: IDraft, publish: boolean) {
        if (!(await this.uploads.save(key, publish))) {
            // What is wrong is inside
            this.open.set(key);
        }
    }

    protected async saveAll() {
        const count = this.uploads.drafts().length;

        if (await this.feedback.confirm('uploads.all', { count }, null)) {
            this.savingAll.set(true);
            await this.uploads.saveAll(true);
            this.savingAll.set(false);
            // The rest are already saved
            this.open.set(this.uploads.drafts().find(({ failure }) => failure)?.key);
        }
    }

    protected async discard({ key, album }: IDraft) {
        if (await this.feedback.confirm('uploads.discard', { title: album.title, count: album.songs.length })) {
            await this.uploads.discard(key);
        }
    }

    private async add(files: IPicked[]) {
        if (files.length) {
            const before = this.uploads.drafts().length;

            await this.feedback.attempt(() => this.uploads.add(files));
            const drafts = this.uploads.drafts();

            // With only one there is nothing to choose
            if (drafts.length === 1 && !before) {
                this.open.set(drafts[0].key);
            } else if (drafts.length === before && !this.uploads.known() && !this.uploads.progress()) {
                this.feedback.refuse('uploads.nothing');
            }
        }
    }
}
