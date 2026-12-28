import { KnownFile, Upload, UploadCreate, UploadsKnown } from '../../../package';

/** Files on their way to Vitral. The bytes go straight there: here is only what they are */
export interface IUploadService {
    /** Which of these files are already here, also halfway */
    known(files: UploadsKnown['files']): Promise<KnownFile[]>;
    /** A new one, or the one that did not finish */
    create(userId: string, file: UploadCreate): Promise<Upload>;
    complete(id: string): Promise<void>;
    cancel(id: string): Promise<void>;
}
