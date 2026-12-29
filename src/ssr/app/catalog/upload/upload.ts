import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton, LlIconButton } from '@litline/design/button';
import { LlCheckbox } from '@litline/design/checkbox';
import { LlDialog } from '@litline/design/dialog';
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
import { findNewArtists, ITwin } from '../../../../music/find-twins.function';
import { People } from '../../../../music/people.class';
import { uniqueNames } from '../../../../music/split-artists.function';

import { AlbumEditor } from '../components/album-editor/album-editor';
import { BatchEditor } from '../components/batch-editor/batch-editor';
import { KeysDialog } from '../components/keys-dialog/keys-dialog';
import { IPublishing, PublishDialog } from '../components/publish-dialog/publish-dialog';
import { UploadState } from '../components/upload-state/upload-state';
import { folderOf, IPicked, pickFiles } from '../functions/pick-files.function';
import { CatalogStore } from '../stores/catalog.store';
import { canChange, ICoverChoice, IChanges, IDraft, UploadsStore } from '../stores/uploads.store';

/** The ones that the user can solve, or has to know */
const FAILURES = ['mistakes', 'unsure', 'QUOTA_EXCEEDED', 'STORAGE_FULL', 'FILE_TOO_LARGE', 'SONG_IN_USE', 'IN_TRASH'];

/** Chooses music, looks at the records that come out of it, and saves them. Meanwhile, it goes up */
@Component({
    selector: 'app-upload',
    imports: [
        ...LL_MENU,
        AlbumCover,
        AlbumEditor,
        BatchEditor,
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
    private readonly dialog = inject(LlDialog);
    private readonly feedback = inject(FeedbackService);

    protected readonly catalog = inject(CatalogStore);
    protected readonly uploads = inject(UploadsStore);
    /** The one that is being written */
    protected readonly open = signal<string | undefined>(undefined);
    protected readonly savingAll = signal(false);
    /** Something is being dragged over the app of Linux */
    protected readonly over = signal(false);
    /** Reading what was chosen */
    protected readonly busy = computed(() => !!this.uploads.reading() || !!this.uploads.opening());
    /** The ones that are changed at once. Only of the ones that are still there */
    protected readonly chosen = linkedSignal<string[], string[]>({
        source: () => this.uploads.drafts().filter(canChange).map(({ key }) => key),
        computation: (keys, before) => (before?.value ?? []).filter((key) => keys.includes(key)),
    });
    protected readonly allChosen = computed(
        () => !!this.chosen().length && this.chosen().length === this.uploads.drafts().filter(canChange).length,
    );
    /** What is already in the catalogue, and in the records of this page */
    protected readonly known = computed(() => {
        const [there, words] = [this.catalog.vocabulary(), this.uploads.words()];

        return {
            artists: uniqueNames([...there.artists, ...words.artists]),
            genres: uniqueNames([...there.genres, ...words.genres]),
            tags: uniqueNames([...there.tags, ...words.tags]),
        };
    });
    /** The ones that seem to be only one */
    protected readonly pieces = computed(() =>
        this.uploads.review().groups.map((group) => ({
            keys: group.map(({ key }) => key),
            title: group[0].album.title,
            names: group.map(({ album }) => `${album.title} (${album.songs.length})`).join(' · '),
        })),
    );
    protected readonly rows = computed(() =>
        this.uploads.drafts().map((draft) => ({
            ...draft,
            ...(this.uploads.review().checked.get(draft.key) ?? { warnings: [], twins: [] }),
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
        const free = !this.busy();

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

    protected chooseCover(key: string, cover: ICoverChoice, isChosen: boolean) {
        this.uploads.chooseCover(key, isChosen ? undefined : cover);
    }

    protected openKeys() {
        this.dialog.open(KeysDialog);
    }

    protected hasIcon({ covers }: IDraft) {
        return covers.some(({ icon }) => icon);
    }

    protected choose(key: string, on: boolean) {
        this.chosen.update((keys) => (on ? [...keys, key] : keys.filter((one) => one !== key)));
    }

    protected chooseAll(on: boolean) {
        this.chosen.set(on ? this.uploads.drafts().filter(canChange).map(({ key }) => key) : []);
    }

    protected changeChosen(changes: IChanges) {
        this.feedback.done('uploads.batch.done', { count: this.chosen().length }, this.uploads.changeAll(this.chosen(), changes));
        this.chosen.set([]);
    }

    protected rename({ name, like }: ITwin) {
        this.feedback.done('uploads.renamed', { name, like }, this.uploads.rename(name, like));
    }

    protected join(keys: string[]) {
        this.uploads.join(keys);
        this.open.set(keys[0]);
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

    /** Nobody publishes what has something to look at without having read it */
    protected async publishAll() {
        const rows = this.rows();
        const warned = rows
            .filter(({ warnings }) => warnings.length)
            .map(({ key, album, warnings }) => ({ key, title: album.title, warnings }));
        const data: IPublishing = {
            ...{ count: rows.length, warned },
            artists: findNewArtists(
                rows.map(({ album }) => album),
                // The ones that share their name are also new
                new People(this.catalog.vocabulary().people).names,
            ),
        };
        const answer = await firstValueFrom(this.dialog.open<'all' | 'clean'>(PublishDialog, { data }).closed);

        if (answer) {
            const left = new Set(answer === 'clean' ? warned.map(({ key }) => key) : []);

            await this.saveAll(rows.flatMap(({ key }) => (left.has(key) ? [] : key)));
        }
    }

    /** The ones that are not in `publish` are drafts */
    protected async saveAll(publish: string[] = []) {
        this.savingAll.set(true);
        await this.uploads.saveAll(publish);
        this.savingAll.set(false);
        // The rest are already saved
        this.open.set(this.uploads.drafts().find(({ failure }) => failure)?.key);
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
            } else if (drafts.length === before && !this.uploads.known() && !this.uploads.progress() && !this.uploads.broken().length) {
                this.feedback.refuse('uploads.nothing');
            }
        }
    }
}
