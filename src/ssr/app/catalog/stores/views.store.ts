import { inject, Injectable, signal } from '@angular/core';

import { CatalogView, CoverWrite, ViewCreate, ViewUpdate } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { onceRendered } from '@common/functions/once-rendered.function';

/** The rows of songs that the curators put in the first screen */
@Injectable({ providedIn: 'root' })
export class ViewsStore {
    private readonly api = inject(CommonTokens.API);
    private readonly first = onceRendered('VIEWS', () => this.api.views.list());
    private readonly all = signal<CatalogView[] | undefined>(undefined);

    /** Nothing when they could not be loaded */
    public readonly views = this.all.asReadonly();

    public async load() {
        this.all.set(await this.first().catch(() => undefined));
    }

    public async create(view: ViewCreate) {
        await this.api.views.create(view);
        await this.refresh();
    }

    public async update(id: string, changes: ViewUpdate) {
        this.show(await this.api.views.update(id, changes));
    }

    public async setCover(id: string, cover: CoverWrite) {
        this.show(await this.api.views.setCover(id, cover));
    }

    /** It moves at once, and goes back when it can not be */
    public async move(from: number, to: number) {
        const before = this.all() ?? [];
        const views = [...before];

        views.splice(to, 0, ...views.splice(from, 1));
        this.all.set(views);

        try {
            await this.api.views.order(views.map(({ id }) => id));
        } catch (error) {
            this.all.set(before);
            throw error;
        }
    }

    public async delete(id: string) {
        await this.api.views.delete(id);
        await this.refresh();
    }

    private async refresh() {
        this.all.set(await this.api.views.list());
    }

    private show(view: CatalogView) {
        this.all.update((views) => views?.map((one) => (one.id === view.id ? view : one)));
    }
}
