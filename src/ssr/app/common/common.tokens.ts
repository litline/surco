import { InjectionToken } from '@angular/core';

import { SurcoApiClient } from '@package';

export const CommonTokens = {
    /** Client of our API. See `provideApi` and `provideServerApi` */
    API: new InjectionToken<SurcoApiClient>('API'),
} as const;
