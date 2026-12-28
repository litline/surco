import { Component, computed, effect, inject, input, model, output, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LlCheckbox } from '@litline/design/checkbox';
import { LlOption } from '@litline/design/core';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlInput } from '@litline/design/input';
import { LlSelect } from '@litline/design/select';
import { LlTag, LlTagSet } from '@litline/design/tag';

import { IAlbumDraft } from '../../../../../music/album-draft.interface';
import { applyCleaning, countCleaned, countRules, NO_CLEANING } from '../../../../../music/apply-cleaning.function';
import { findDoubts, toReplacer } from '../../../../../music/clean-songs.function';
import { CLEAN_RULES, CleanRule, ICleaning, IPattern, SAFE_RULES } from '../../../../../music/cleaning.interface';
import { toReader } from '../../../../../music/read-pattern.function';

import { CatalogStore } from '../../stores/catalog.store';

/**
 * Takes out of the titles what is not a title. Everything can be turned off again, and what is written by hand stays.
 * What is being written here is only a preview until somebody says that it is right
 */
@Component({
    selector: 'app-title-cleaner',
    imports: [
        ...LL_FORM_FIELD_DIRECTIVES,
        LlButton,
        LlCheckbox,
        LlInput,
        LlOption,
        LlSelect,
        LlTag,
        LlTagSet,
        TranslocoPipe,
    ],
    templateUrl: './title-cleaner.html',
    styleUrl: './title-cleaner.scss',
})
export class TitleCleaner {
    private readonly catalog = inject(CatalogStore);

    public readonly album = model.required<IAlbumDraft>();
    public readonly several = input(false);
    public readonly cleanAll = output<ICleaning>();
    /** The record with what is being written, or nothing */
    public readonly previewChange = output<IAlbumDraft | undefined>();

    protected readonly find = signal('');
    protected readonly by = signal('');
    protected readonly regex = signal(false);
    protected readonly text = signal('');
    protected readonly from = signal<IPattern['from']>('title');

    private readonly artists = computed(() => this.catalog.vocabulary().artists);
    protected readonly cleaning = computed(() => this.album().cleaning ?? NO_CLEANING);
    /** Only the ones that have something to do here */
    protected readonly rules = computed(() => {
        const counts = countRules(this.album(), this.artists());
        const { rules } = this.cleaning();

        return CLEAN_RULES.flatMap((rule) => {
            const count = counts.get(rule)!;

            return count ? [{ rule, count, on: rules.includes(rule) }] : [];
        });
    });
    protected readonly active = computed(
        () => this.rules().some(({ on }) => on) || !!this.cleaning().replacements.length || !!this.cleaning().pattern,
    );
    protected readonly safe = computed(() => this.rules().some(({ rule, on }) => !on && SAFE_RULES.includes(rule)));
    protected readonly cleaned = computed(() => countCleaned(this.album()));
    /** Until what is safe has been cleaned, most of them are only waiting for that */
    protected readonly doubts = computed(() =>
        this.safe() ? '' : findDoubts(this.album().songs.map(({ title }) => title)).join(', '),
    );

    private readonly replacement = computed(() => ({ find: this.find(), by: this.by(), regex: this.regex() }));
    private readonly pattern = computed<IPattern>(() => ({ text: this.text(), from: this.from() }));
    protected readonly wrong = computed(() => !!this.find() && !toReplacer(this.replacement()));
    protected readonly noFields = computed(() => !!this.text().trim() && !toReader(this.pattern()));

    protected readonly replaced = computed(() =>
        this.find() && !this.wrong()
            ? this.clean({ replacements: [...this.cleaning().replacements, this.replacement()] })
            : undefined,
    );
    protected readonly read = computed(() =>
        this.text().trim() && !this.noFields() ? this.clean({ pattern: this.pattern() }) : undefined,
    );
    protected readonly willReplace = computed(() => this.countIn(this.replaced()));
    protected readonly willRead = computed(() => this.countIn(this.read()));

    constructor() {
        effect(() => this.previewChange.emit(this.replaced() ?? this.read()));
    }

    protected toggle(rule: CleanRule) {
        const { rules } = this.cleaning();

        this.set({ rules: rules.includes(rule) ? rules.filter((one) => one !== rule) : [...rules, rule] });
    }

    protected cleanSafe() {
        this.set({ rules: [...new Set([...this.cleaning().rules, ...SAFE_RULES])] });
    }

    protected undo() {
        this.set({ rules: [], replacements: [], pattern: undefined });
    }

    protected replace() {
        this.album.set(this.replaced()!);
        this.find.set('');
        this.by.set('');
    }

    protected keep(index: number) {
        this.set({ replacements: this.cleaning().replacements.filter((_, place) => place !== index) });
    }

    protected readAll() {
        this.album.set(this.read()!);
        this.text.set('');
    }

    protected set(changes: Partial<ICleaning>) {
        this.album.set(this.clean(changes));
    }

    private clean(changes: Partial<ICleaning>) {
        return applyCleaning(this.album(), { ...this.cleaning(), ...changes }, this.artists());
    }

    /** In how many songs something would change */
    private countIn(next?: IAlbumDraft) {
        const now = new Map(this.album().songs.map((song) => [song.key, song]));

        return (
            next?.songs.filter((song) =>
                (['title', 'artists', 'disc', 'track', 'year'] as const).some(
                    (field) => `${song[field]}` !== `${now.get(song.key)![field]}`,
                ),
            ).length ?? 0
        );
    }
}
