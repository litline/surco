export const CatalogTokens = {
    IAlbumService: Symbol.for('IAlbumService'),
    IArtistNamesService: Symbol.for('IArtistNamesService'),
    IArtistTagService: Symbol.for('IArtistTagService'),
    ICatalogController: Symbol.for('ICatalogController'),
    ICatalogService: Symbol.for('ICatalogService'),
    ICheckService: Symbol.for('ICheckService'),
    IFileService: Symbol.for('IFileService'),
    ISyncService: Symbol.for('ISyncService'),
    IViewsController: Symbol.for('IViewsController'),
    IViewService: Symbol.for('IViewService'),
} as const;
