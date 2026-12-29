import { CATALOG } from './001-catalog';
import { LISTENING } from './002-listening';
import { LISTS } from './003-lists';
import { SHARING } from './004-sharing';
import { NAMES } from './005-names';
import { RANKINGS } from './006-rankings';
import { COVERS } from './007-covers';
import { CATALOG_NEWS } from './008-catalog-news';
import { OUTSIDE } from './009-outside';
import { NOTES } from './010-notes';
import { KEYS } from './011-keys';
import { IMPORTS } from './012-imports';
import { HOMONYMS } from './013-homonyms';
import { ARTIST_PAGES } from './014-artist-pages';

/** In order. The version of each one is its position */
export const MIGRATIONS = [
    ...[CATALOG, LISTENING, LISTS, SHARING, NAMES, RANKINGS, COVERS, CATALOG_NEWS, OUTSIDE],
    ...[NOTES, KEYS, IMPORTS, HOMONYMS, ARTIST_PAGES],
];
