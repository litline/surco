import { randomUUID } from 'node:crypto';

import { injectable } from 'inversify';

import { conflict, notFound } from '../../crosscutting/common/errors/http-error';

import { IDeviceService, IOffer } from '../interfaces/sharing.service.interface';

/** Who asks also has the server: it is not worth waiting for long */
const PATIENCE = 4000;
/** Devices that are asked for each song. The first one may be busy, or have left without saying it */
const ATTEMPTS = 2;

interface IDevice {
    user: string;
    /** Of `networkOf`. It goes away with the device: it is not written anywhere */
    network: string;
    songs: ReadonlySet<string>;
    offer(offer: IOffer): void;
    /** How many times it has been asked: the work is shared too */
    asked: number;
}

interface IWaiting {
    user: string;
    finish(sdp?: string): void;
}

@injectable()
export class DeviceService implements IDeviceService {
    private readonly devices = new Map<string, IDevice>();
    private readonly waiting = new Map<string, IWaiting>();

    public open(id: string, user: string, network: string, offer: IDevice['offer']) {
        const before = this.devices.get(id);

        if (before && before.user !== user) {
            throw conflict('DEVICE_IN_USE', 'This device is of somebody else');
        }

        const device: IDevice = {
            ...{ user, network, offer },
            ...{ songs: before?.songs ?? new Set(), asked: before?.asked ?? 0 },
        };

        this.devices.set(id, device);

        return () => {
            // It may have come back before the old one was noticed to be gone
            if (this.devices.get(id) === device) {
                this.devices.delete(id);
            }
        };
    }

    public setSongs(id: string, user: string, songs: string[]) {
        const device = this.devices.get(id);

        if (device?.user !== user) {
            throw notFound('Device');
        }

        device.songs = new Set(songs);
    }

    public count(song: string) {
        return this.with(song).length;
    }

    public async connect(song: string, sdp: string, network: string) {
        const devices = this.with(song)
            .map((device) => ({ device, near: !!network && device.network === network, luck: Math.random() }))
            // What does not go out of a house costs nothing to anybody. Among the others, the work is shared
            .sort(
                (one, other) =>
                    Number(other.near) - Number(one.near) ||
                    one.device.asked - other.device.asked ||
                    one.luck - other.luck,
            )
            .slice(0, ATTEMPTS);

        for (const { device, near } of devices) {
            const answer = await this.ask(device, { song, sdp, near });

            if (answer) {
                return { sdp: answer, near };
            }
        }

        throw notFound('Device');
    }

    public answer(offer: string, user: string, sdp?: string) {
        const waiting = this.waiting.get(offer);

        // Too late, or it was not asked to this person
        if (waiting?.user !== user) {
            throw notFound('Offer');
        }

        waiting.finish(sdp);
    }

    public now() {
        const devices = [...this.devices.values()];

        return {
            devices: devices.length,
            people: new Set(devices.map(({ user }) => user)).size,
            songs: new Set(devices.flatMap(({ songs }) => [...songs])).size,
        };
    }

    private with(song: string) {
        return [...this.devices.values()].filter(({ songs }) => songs.has(song));
    }

    private ask(device: IDevice, offer: Omit<IOffer, 'id'>) {
        return new Promise<string | undefined>((resolve) => {
            const id = randomUUID();
            const finish = (answer?: string) => {
                clearTimeout(timer);
                this.waiting.delete(id);
                resolve(answer);
            };
            const timer = setTimeout(finish, PATIENCE);

            device.asked++;
            this.waiting.set(id, { user: device.user, finish });
            device.offer({ id, ...offer });
        });
    }
}
