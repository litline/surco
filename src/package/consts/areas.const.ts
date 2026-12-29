/**
 * Parts of Surco that are given apart, with what can be done in each one. In Keto they are `Resource:surco/<area>`, and
 * `manage` is its permission `update`
 */
export const AREAS = {
    catalog: ['manage'],
    uploads: ['manage'],
} as const;

export type Area = keyof typeof AREAS;
