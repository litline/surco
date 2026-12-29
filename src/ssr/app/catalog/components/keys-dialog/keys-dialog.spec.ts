import { TestBed } from '@angular/core/testing';

import { DialogRef } from '@angular/cdk/dialog';

import { getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getScreen } from '@mocks/screen.mock';

import { KeysDialog } from './keys-dialog';

const KEY = { id: 'one', name: 'Portátil', createdAt: '2026-12-01T10:00:00.000Z', expiresAt: '2027-03-01T10:00:00.000Z' };

describe('KeysDialog', () => {
    it('should make a key, show it once, and delete it', async () => {
        const api = getApi();
        const close = vi.fn();
        TestBed.configureTestingModule({ providers: [provideAppTesting(api), { provide: DialogRef, useValue: { close } }] });
        const screen = getScreen(TestBed.createComponent(KeysDialog));
        await screen.settle();

        api.keys.create.mockResolvedValue({ ...KEY, key: 'surco_secret' });
        api.keys.list.mockResolvedValue([{ ...KEY, usedAt: '2026-12-02T10:00:00.000Z' }]);
        await screen.press('Crear clave');
        expect(api.keys.create).not.toHaveBeenCalled();
        screen.field('Nombre de la clave').value = ' Portátil ';
        await screen.press('Crear clave');
        expect(api.keys.create).toHaveBeenCalledWith('Portátil');
        expect(screen.text()).toContain('surco_secret');
        expect(screen.text()).toContain('usada el');

        api.keys.delete.mockResolvedValue(undefined);
        api.keys.list.mockResolvedValue([]);
        await screen.press('Borrar Portátil');
        screen.all('.cdk-overlay-container button').find((one) => one.textContent!.trim() === 'Borrar')!.click();
        await vi.waitFor(() => expect(api.keys.delete).toHaveBeenCalledWith('one'));
        await screen.settle();
        expect(screen.text()).not.toContain('Portátil');

        api.keys.create.mockRejectedValue({ code: 'TOO_MANY_KEYS' });
        screen.field('Nombre de la clave').value = 'Otra';
        await screen.press('Crear clave');
        expect(screen.text()).toContain('No puede haber más de 10 claves');
        await screen.press('Cerrar');
        expect(close).toHaveBeenCalled();
    });
});
