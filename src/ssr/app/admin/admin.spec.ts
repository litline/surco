import { TestBed } from '@angular/core/testing';

import { LlDialog } from '@litline/design/dialog';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getScreen } from '@mocks/screen.mock';

import { Access, Permission } from '@package';

import { SessionStore } from '@common/stores/session.store';

import { Admin } from './admin';
import { BIA } from './bia.token';
import { slug } from './functions/slug.function';

const access: Access = {
    application: 'surco',
    people: [
        { id: 'ada', name: 'Ada', email: 'ada@example.com', lastSeenAt: '2026-12-25T10:00:00.000Z' },
        { id: 'bob', name: 'Bob', lastSeenAt: '2026-12-25T10:00:00.000Z' },
    ],
    profiles: [
        { name: 'admin', permissions: ['use', 'configure'], members: ['ada'] },
        { name: 'curator', permissions: ['use', 'catalog:manage'], members: [] },
        { name: 'listener', permissions: ['use'], members: ['bob', 'eve'] },
        { name: 'mis-amigos', permissions: ['use', 'members'], members: [] },
    ],
};
const biaError = (status: number) => Object.assign(new Error(), { name: 'BiaApiError', status });

describe('Admin', () => {
    let api: ReturnType<typeof getApi>;
    const bia = { members: vi.fn(), search: vi.fn(), saveMember: vi.fn(), saveProfile: vi.fn(), deleteProfile: vi.fn() };

    const render = async (permissions: Permission[] = ['use', 'configure', 'members', 'catalog:manage']) => {
        api.me.mockResolvedValue({ ...ADA_ME, permissions });
        TestBed.configureTestingModule({
            providers: [provideAppTesting(api), { provide: BIA, useValue: () => ({ applications: bia }) }],
        });
        await TestBed.inject(SessionStore).load();
        const screen = getScreen(TestBed.createComponent(Admin));
        await screen.settle();
        await screen.settle();
        const row = (name: string) => screen.all('.row').find((one) => one.textContent!.includes(name))!;

        return {
            ...screen,
            row,
            open: async (name: string) => {
                row(name).click();
                await screen.settle();
            },
            check: async (selector: string, name: string) => {
                screen
                    .all(selector)
                    .find((one) => one.parentElement!.textContent!.includes(name))!
                    .querySelector<HTMLElement>('input, button')!
                    .click();
                await screen.settle();
            },
        };
    };

    beforeEach(() => {
        api = getApi();
        api.access.mockResolvedValue(access);
        api.catalog.get.mockResolvedValue({
            ...{ albums: [], loose: [], trash: [], unfinished: 0, used: 3_000_000 },
            space: { limit: 10_000_000, free: 7_000_000 },
        });
        Object.values(bia).forEach((call) => call.mockReset().mockResolvedValue(undefined));
        bia.members.mockResolvedValue([{ id: 'eve', name: 'Eve', profiles: ['listener'] }]);
    });
    afterEach(() => {
        TestBed.inject(LlDialog).closeAll();
        document.body.replaceChildren();
    });

    it('should show who can enter, also who has not done it yet', async () => {
        const { row, all, text } = await render();

        expect(row('Ada').textContent).toContain('Administración');
        expect(row('Eve').textContent).toContain('Oyente');
        expect(row('Eve').textContent).toContain('Aún no ha entrado');
        expect(all('[role=tab]')).toHaveLength(3);
        expect(text()).not.toContain('Bia no responde');
    });

    it('should change the profiles of someone in Bia', async () => {
        const { open, check, press, text, all } = await render();
        await open('Bob');
        expect(text()).toContain('Con esto puede');
        await check('ll-checkbox', 'Oyente');
        expect(text()).toContain('No puede entrar en Surco');
        await check('ll-checkbox', 'Curador');
        await press('Guardar');

        expect(bia.saveMember).toHaveBeenCalledWith('surco', 'bob', { profiles: ['curator'] });
        // Surco forgets what it remembered
        expect(api.access).toHaveBeenCalledTimes(2);
        expect(all('app-person-dialog')).toHaveLength(0);
    });

    it('should give access to an account of Bia', async () => {
        bia.search.mockResolvedValue([{ id: 'dan', name: 'Dan' }]);
        const { write, all, settle, check, press } = await render();
        await write('Dar acceso a alguien', 'da');
        await vi.waitFor(() => expect(bia.search).toHaveBeenCalledWith('surco', 'da'));
        await settle();
        all('ll-option')[0].click();
        await settle();
        await check('ll-checkbox', 'Oyente');
        await press('Guardar');
        expect(bia.saveMember).toHaveBeenCalledWith('surco', 'dan', { profiles: ['listener'] });
    });

    it('should not offer what the person does not have', async () => {
        const { open, all, text } = await render(['use', 'members']);
        await open('Bob');
        const disabled = all('ll-checkbox').map((one) => one.querySelector('input')!.disabled);

        expect(disabled).toStrictEqual([true, true, false, false]);
        expect(text()).toContain('Da permisos que tú no tienes');
        expect(all('[role=tab]')).toHaveLength(2);
    });

    it('should say why it was not possible', async () => {
        const { open, check, press, text } = await render();
        bia.saveMember.mockRejectedValue(biaError(409));
        await open('Ada');
        await check('ll-checkbox', 'Administración');
        await press('Guardar');
        expect(text()).toContain('No puedes quitarte a ti la administración');
    });

    it('should show everything when Bia does not answer, without changing it', async () => {
        bia.members.mockRejectedValue(new TypeError('fetch failed'));
        const { text, row, all } = await render();
        expect(text()).toContain('Bia no responde');
        expect(row('eve')).toBeDefined();
        expect(all('app-person-picker')).toHaveLength(0);
    });

    it('should create, change and delete profiles', async () => {
        const { all, settle, press, write, check } = await render();
        all('[role=tab]')[1].click();
        await settle();
        await press('Nuevo perfil');
        await write('Nombre', 'Mis Amigos');
        await check('ll-slide-toggle', 'Etiquetar, ordenar y publicar música');
        await press('Guardar');
        expect(bia.saveProfile).toHaveBeenLastCalledWith('surco', 'mis-amigos-2', {
            permissions: ['use'],
            levels: { catalog: 'manage', uploads: 'none' },
        });

        // Who brings songs also writes them. Without one, neither the other
        await press('Cambiar el perfil Oyente');
        await check('ll-slide-toggle', 'Subir música');
        await press('Guardar');
        expect(bia.saveProfile).toHaveBeenLastCalledWith('surco', 'listener', {
            permissions: ['use'],
            levels: { catalog: 'manage', uploads: 'manage' },
        });
        await press('Cambiar el perfil Oyente');
        await check('ll-slide-toggle', 'Subir música');
        await check('ll-slide-toggle', 'Etiquetar, ordenar y publicar música');
        await press('Guardar');
        expect(bia.saveProfile).toHaveBeenLastCalledWith('surco', 'listener', {
            permissions: ['use'],
            levels: { catalog: 'none', uploads: 'none' },
        });

        await press('Cambiar el perfil Oyente');
        await check('ll-slide-toggle', 'Decidir quién entra');
        await press('Guardar');
        expect(bia.saveProfile).toHaveBeenLastCalledWith('surco', 'listener', {
            permissions: ['use', 'manageMembers'],
            levels: { catalog: 'none', uploads: 'none' },
        });
        await press('Cambiar el perfil Curador');
        await check('ll-slide-toggle', 'Administrarlo todo');
        await press('Guardar');
        expect(bia.saveProfile).toHaveBeenLastCalledWith('surco', 'curator', {
            permissions: ['use', 'configure'],
            levels: { catalog: 'none', uploads: 'none' },
        });

        await press('Cambiar el perfil mis-amigos');
        await press('Borrar');
        await press('Borrar');
        expect(bia.deleteProfile).toHaveBeenCalledWith('surco', 'mis-amigos');
    });

    it('should say when there is nothing to see, or it can not be seen', async () => {
        api.access.mockRejectedValueOnce(new Error('down'));
        const { text, press, all } = await render();
        expect(text()).toContain('Algo ha fallado');
        await press('Reintentar');
        await vi.waitFor(() => expect(all('ll-tab-group')).toHaveLength(1));
    });

    it('should say how to change the profiles when the session of Bia is not here', async () => {
        bia.members.mockRejectedValue(biaError(401));
        expect((await render()).text()).toContain('Tu sesión de Bia ha terminado');
        TestBed.resetTestingModule();

        vi.stubGlobal('isTauri', true);
        const { text } = await render();
        expect(text()).toContain('abre Surco en tu navegador');
        expect(text()).not.toContain('Cierra sesión');
        vi.unstubAllGlobals();
    });

    it('should be closed for who does not administrate', async () => {
        expect((await render(['use'])).text()).toContain('No tienes nada que administrar');
        expect(api.access).not.toHaveBeenCalled();
    });

    it('should name profiles as Keto wants', () => {
        expect(slug('  Mis Amigos ñ ', [])).toBe('mis-amigos-n');
        expect(slug('¿?', ['profile'])).toBe('profile-2');
    });
});
