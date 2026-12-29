import { UploadKey } from '../../../package';

import { ICurrentSession } from './session.service.interface';

export interface IKeyService {
    /** The ones of a person that still work */
    all(userId: string): Promise<UploadKey[]>;
    /** With its value, that is never shown again */
    create(userId: string, name: string): Promise<UploadKey & { key: string }>;
    delete(userId: string, id: string): Promise<void>;
    /** Whose it is */
    get(key: string): Promise<ICurrentSession | undefined>;
}
