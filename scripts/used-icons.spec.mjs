import { readFileSync } from 'node:fs';

import { iconsIn, usedIcons } from './used-icons.mjs';

describe('The icons', () => {
    it('should be found wherever they are written', () => {
        expect(
            iconsIn(`
                <ll-icon [size]="18">close</ll-icon>
                <ll-icon>{{ mode() === 'dark' ? 'light_mode' : 'dark_mode' }}</ll-icon>
                <ll-icon>{{ item.icon }}</ll-icon>
                <ll-alert icon="error" role="status">
                <ll-alert [icon]="lost() ? 'wifi_off' : 'info'">
                { icon: 'home', label: 'title' };
                icon = computed(() => repeat() === 'one' ? 'repeat_one' : 'repeat');
                const DEFAULT_ICONS = { success: 'check', warning: 'warning' };
            `).sort(),
        ).toStrictEqual(
            [
                ...['check', 'close', 'dark_mode', 'error', 'home', 'info', 'light_mode', 'repeat', 'repeat_one', 'warning'],
                'wifi_off',
            ].sort(),
        );
    });

    it('should all be in the font: if not, run `npm run build:icons`', () => {
        expect(JSON.parse(readFileSync('src/fonts/icons.json', 'utf8'))).toStrictEqual(usedIcons());
    });
});
