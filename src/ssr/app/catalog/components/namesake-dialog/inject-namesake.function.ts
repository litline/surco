import { inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { LlDialog } from '@litline/design/dialog';

import { CatalogStore } from '../../stores/catalog.store';

import { NamesakeDialog } from './namesake-dialog';

/** Asks what tells apart one more artist with this name. Gives how it is written from now on, or nothing */
export function injectNamesake() {
    const dialog = inject(LlDialog);
    const catalog = inject(CatalogStore);

    return async (name: string): Promise<string | undefined> => {
        const { closed } = dialog.open<string>(NamesakeDialog, { data: { name } });
        const detail = await firstValueFrom(closed, { defaultValue: undefined });

        return detail && catalog.addNamesake(name, detail);
    };
}
