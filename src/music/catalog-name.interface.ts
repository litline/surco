/** Another way to write an artist of the catalogue */
export interface IOtherName {
    name: string;
    artist: string;
}

/** How the artists of the catalogue are written, and what else they are called */
export type CatalogName = IOtherName | string;
