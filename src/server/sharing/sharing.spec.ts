import { randomUUID } from 'node:crypto';

import { getSurco } from '@mocks/catalog.mock';
import { ADA, addPeople, BOB, getDatabase } from '@mocks/database.mock';
import { getGuard, serve } from '@mocks/serve.mock';

import { SharingController } from './controllers/sharing.controller';
import { IOffer } from './interfaces/sharing.service.interface';
import { DeviceService } from './services/device.service';

const PRINT = 'a'.repeat(64);
const OTHER = 'b'.repeat(64);

describe('DeviceService', () => {
    const [one, other, song] = [randomUUID(), randomUUID(), randomUUID()];
    let devices: DeviceService;

    beforeEach(() => {
        vi.useFakeTimers();
        devices = new DeviceService();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    /** A device of Bob with the song, which answers like this */
    const open = (id: string, answer?: (offer: IOffer) => void, network = 'far') => {
        const offer = vi.fn(answer);
        const close = devices.open(id, BOB, network, offer);
        devices.setSongs(id, BOB, [song]);

        return { offer, close };
    };

    it('should put in contact who wants a song with who has it', async () => {
        const { offer, close } = open(one, ({ id, sdp }) => devices.answer(id, BOB, `answer to ${sdp}`));

        expect(devices.count(song)).toBe(1);
        await expect(devices.connect(song, 'offer', 'home')).resolves.toStrictEqual({ sdp: 'answer to offer', near: false });
        expect(offer).toHaveBeenCalledWith({ id: expect.any(String), song, sdp: 'offer', near: false });
        expect(devices.now()).toStrictEqual({ devices: 1, people: 1, songs: 1 });
        close();
        expect(devices.count(song)).toBe(0);
        await expect(devices.connect(song, 'offer', 'home')).rejects.toMatchObject({ status: 404 });
    });

    it('should ask another one when the first can not, and share the work', async () => {
        const busy = open(one, ({ id }) => devices.answer(id, BOB));
        const free = open(other, ({ id }) => devices.answer(id, BOB, 'yes'));

        for (let time = 0; time < 4; time++) {
            await expect(devices.connect(song, 'offer', 'home')).resolves.toMatchObject({ sdp: 'yes' });
        }

        expect(free.offer).toHaveBeenCalledTimes(4);
        expect(busy.offer.mock.calls.length).toBeGreaterThan(0);
        expect(busy.offer.mock.calls.length).toBeLessThanOrEqual(4);
    });

    it('should ask first the one of the same network, and then the others', async () => {
        const far = open(one, ({ id }) => devices.answer(id, BOB, 'far'));
        const near = open(other, ({ id }) => devices.answer(id, BOB, 'near'), 'home');

        for (let time = 0; time < 3; time++) {
            await expect(devices.connect(song, 'offer', 'home')).resolves.toStrictEqual({ sdp: 'near', near: true });
        }

        expect(far.offer).not.toHaveBeenCalled();
        near.close();
        await expect(devices.connect(song, 'offer', 'home')).resolves.toStrictEqual({ sdp: 'far', near: false });
        // Not knowing where two of them are does not put them together
        open(other, ({ id }) => devices.answer(id, BOB, 'unknown'), '');
        far.close();
        await expect(devices.connect(song, 'offer', '')).resolves.toMatchObject({ near: false });
    });

    it('should not wait for long for the ones that do not answer', async () => {
        const { offer } = open(one);
        const connecting = expect(devices.connect(song, 'offer', 'home')).rejects.toMatchObject({ status: 404 });

        await vi.advanceTimersByTimeAsync(4000);
        await connecting;
        // Too late
        expect(() => devices.answer(offer.mock.calls[0][0].id, BOB, 'yes')).toThrow('Offer not found');
    });

    it('should not let anybody speak for another one', async () => {
        const { offer } = open(one);
        const connecting = devices.connect(song, 'offer', 'home').catch(() => {});

        expect(() => devices.answer(offer.mock.calls[0][0].id, ADA, 'mine')).toThrow('Offer not found');
        expect(() => devices.setSongs(one, ADA, [])).toThrow('Device not found');
        expect(() => devices.open(one, ADA, 'far', () => {})).toThrow('This device is of somebody else');
        await vi.runAllTimersAsync();
        await connecting;
    });

    it('should not forget the one that came back before leaving', () => {
        const before = open(one);

        devices.open(one, BOB, 'far', () => {});
        before.close();
        expect(devices.count(song)).toBe(1);
    });
});

describe('SharingService', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let surco: Awaited<ReturnType<typeof getSurco>>;
    let song: string;

    beforeAll(async () => {
        database = await getDatabase();
        await addPeople(database);
    });
    afterAll(() => database.close());
    beforeEach(async () => {
        surco = await getSurco(database);
        const { id, ids } = await surco.record(['Uno']);

        await surco.albums.setState(ADA, id, 'published');
        [song] = ids;
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('should believe what a song is when two people say the same', async () => {
        await surco.sharing.savePrint(ADA, song, PRINT);
        await surco.sharing.savePrint(ADA, song, PRINT);
        await surco.sharing.savePrint(BOB, song, OTHER);
        await expect(surco.sharing.print(song)).resolves.toBeUndefined();

        await surco.sharing.savePrint(BOB, song, PRINT);
        await expect(surco.sharing.print(song)).resolves.toBe(PRINT);
    });

    it('should believe who keeps the catalogue before anybody else', async () => {
        const carol = randomUUID();
        await database.query(`insert into users (id, name) values ($1, 'Carol')`, [carol]);
        await surco.sharing.savePrint(ADA, song, OTHER);
        await surco.sharing.savePrint(BOB, song, OTHER);
        surco.curators.add(carol);
        await surco.sharing.savePrint(carol, song, PRINT);

        await expect(surco.sharing.print(song)).resolves.toBe(PRINT);
    });

    it('should say with the permission whether another device could give it', async () => {
        await expect(surco.listen.download(ADA, song)).resolves.not.toHaveProperty('print');

        surco.curators.add(ADA);
        await surco.sharing.savePrint(ADA, song, PRINT);
        surco.devices.open(song, BOB, 'far', () => {});
        surco.devices.setSongs(song, BOB, [song]);
        await expect(surco.listen.download(ADA, song)).resolves.toMatchObject({ devices: 1, print: PRINT });
    });

    it('should not say anything of a song that nobody can hear', async () => {
        const { ids } = await surco.record(['Oculta'], { title: 'Otro' });

        await expect(surco.sharing.savePrint(ADA, ids[0], PRINT)).rejects.toMatchObject({ status: 404 });
    });

    describe('in the API', () => {
        const start = (closed: Parameters<typeof getGuard>[0] = []) => {
            // The one of the test is needed to call to our own server
            vi.unstubAllGlobals();

            return serve(new SharingController(getGuard(closed), surco.devices, surco.sharing));
        };

        it('should tell a device who wants a song, and give its answer', async () => {
            const { url, call } = await start();
            const device = randomUUID();
            const leaving = new AbortController();
            const events = await fetch(`${url}/sharing/events?device=${device}`, { signal: leaving.signal });
            const reader = events.body!.pipeThrough(new TextDecoderStream()).getReader();

            expect(events.headers.get('content-type')).toBe('text/event-stream');
            expect((await reader.read()).value).toContain('retry');
            await expect(call('PUT', `/sharing/devices/${device}`, { songs: [song] })).resolves.toMatchObject({
                status: 204,
            });

            const connecting = call('POST', '/sharing/offers', { song, sdp: 'offer' });
            const { value } = await reader.read();
            const offer = JSON.parse(/data: (.*)/.exec(value!)![1]);

            expect(offer).toStrictEqual({ id: expect.any(String), song, sdp: 'offer', near: true });
            await expect(call('POST', `/sharing/offers/${offer.id}/answer`, { sdp: 'yes' })).resolves.toMatchObject({
                status: 204,
            });
            await expect(connecting).resolves.toMatchObject({ status: 200, body: { sdp: 'yes', near: true } });

            leaving.abort();
            await vi.waitFor(() => expect(surco.devices.count(song)).toBe(0));
        });

        it('should add up where the music comes from', async () => {
            const { call } = await start();
            const report = { direct: 10, relayed: 5, shared: 85, tries: 2, reached: 1 };

            await call('POST', '/sharing/reports', report);
            await expect(call('POST', '/sharing/reports', report)).resolves.toMatchObject({ status: 204 });
            const { body } = await call('GET', '/sharing');

            expect(body).toMatchObject({ now: { devices: 0, people: 0, songs: 0 }, songs: 1 });
            expect(body.days).toHaveLength(30);
            expect(body.days[0]).toMatchObject({ direct: 0, shared: 0 });
            expect(body.days[29]).toStrictEqual({
                day: expect.stringMatching(/^\d{4}-\d\d-\d\d$/),
                ...{ direct: 20, relayed: 10, shared: 170, tries: 4, reached: 2 },
            });
        });

        it('should take what a song is', async () => {
            const { call } = await start();

            await expect(call('POST', '/sharing/prints', { song, print: PRINT })).resolves.toMatchObject({ status: 204 });
            await expect(call('POST', '/sharing/prints', { song, print: 'x' })).resolves.toMatchObject({ status: 400 });
        });

        it.each([
            ['GET', '/sharing/events?device=me', undefined],
            ['PUT', `/sharing/devices/${ADA}`, { songs: ['one'] }],
            ['POST', '/sharing/offers', { song: ADA }],
            ['POST', '/sharing/reports', { direct: -1, relayed: 0, shared: 0, tries: 0, reached: 0 }],
        ])('should refuse %s %s %j', async (method, path, body) => {
            await expect((await start()).call(method, path, body)).resolves.toMatchObject({ status: 400 });
        });

        it('should only let see the numbers to who administrates', async () => {
            await expect((await start(['members'])).call('GET', '/sharing')).resolves.toMatchObject({ status: 403 });
            await expect(
                (await start()).call('POST', '/sharing/offers', { song: randomUUID(), sdp: 'offer' }),
            ).resolves.toMatchObject({ status: 404 });
        });
    });
});
