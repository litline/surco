import { Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LlDialog } from '@litline/design/dialog';
import { LlGlyph } from '@litline/design/glyph';
import { LlIcon } from '@litline/design/icon';

import { AlbumCover } from '@common/components/album-cover/album-cover';
import { SessionStore } from '@common/stores/session.store';

import { DeviceStore } from '../../device/device.store';
import { Nothing } from '../../music/components/nothing/nothing';

import { ListDialog } from '../components/list-dialog/list-dialog';
import { FAVORITES } from '../favorites.const';
import { MineStore } from '../mine.store';

/** Favourites and lists of who listens. Nobody else sees them */
@Component({
    selector: 'app-mine',
    imports: [AlbumCover, LlButton, LlGlyph, LlIcon, Nothing, RouterLink, TranslocoPipe],
    templateUrl: './mine.html',
    styleUrl: './mine.scss',
})
export class MinePage {
    private readonly dialog = inject(LlDialog);
    private readonly router = inject(Router);

    protected readonly device = inject(DeviceStore);
    protected readonly mine = inject(MineStore);
    protected readonly session = inject(SessionStore);
    protected readonly favorites = FAVORITES;

    protected async create() {
        const { closed } = this.dialog.open<string>(ListDialog, { data: {} });
        const id = await firstValueFrom(closed, { defaultValue: undefined });

        if (id) {
            await this.router.navigate(['/mine', id]);
        }
    }
}
