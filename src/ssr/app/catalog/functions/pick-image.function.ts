import { CoverWrite } from '@package';

import { pickFiles } from './pick-files.function';
import { shrinkCover } from './shrink-cover.function';

/** Text for why it could not be */
export const imageError = (error: unknown) =>
    (error as Error).name === 'InvalidStateError' ? 'cover.unreadable' : 'error';

/** An image of the device, as the screens use it. Nothing when the user changes its mind */
export async function pickImage(): Promise<CoverWrite | undefined> {
    const [picked] = await pickFiles({ accept: 'image/*', multiple: false });

    return picked && shrinkCover(picked.file);
}
