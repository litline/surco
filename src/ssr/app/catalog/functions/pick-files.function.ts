export interface IPicked {
    file: File;
    /** Folders where it was, from the one that was chosen: `Triana/El patio` */
    path: string;
}

/** Of `Triana/El patio/01.flac`, only the folders */
export const folderOf = (path: string) => path.split('/').slice(0, -1).join('/');

/** The window of the browser that chooses files. Nothing when the user changes its mind */
export function pickFiles({ folder = false, accept = '', multiple = true } = {}): Promise<IPicked[]> {
    return new Promise((resolve) => {
        const input = document.createElement('input');
        const end = (files: File[]) => {
            input.remove();
            resolve(files.map((file) => ({ file, path: folderOf(file.webkitRelativePath ?? '') })));
        };

        input.type = 'file';
        input.multiple = multiple;
        input.webkitdirectory = folder;
        input.accept = accept;
        input.hidden = true;
        input.addEventListener('change', () => end([...(input.files ?? [])]));
        input.addEventListener('cancel', () => end([]));
        // Some only open it for what is in the page
        document.body.append(input);
        input.click();
    });
}
