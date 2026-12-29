import { inject, Injectable, signal } from '@angular/core';

import { Imports } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { onceRendered } from '@common/functions/once-rendered.function';

/** The links whose music is on its way */
@Injectable({ providedIn: 'root' })
export class ImportsStore {
    private readonly api = inject(CommonTokens.API);
    private readonly first = onceRendered('IMPORTS', () => this.api.imports.list());
    private readonly all = signal<Imports | undefined>(undefined);

    /** Nothing when they could not be loaded */
    public readonly line = this.all.asReadonly();

    public async load() {
        this.all.set(await this.first().catch(() => undefined));
    }

    public async refresh() {
        this.all.set(await this.api.imports.list());
    }

    /** Returns how many were not there */
    public async add(urls: string[]) {
        const { added } = await this.api.imports.add(urls);
        await this.refresh();

        return added;
    }

    public async retry(id: string) {
        await this.api.imports.retry(id);
        await this.refresh();
    }

    public async delete(id: string) {
        await this.api.imports.delete(id);
        await this.refresh();
    }
}
