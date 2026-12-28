import { Area, AREAS, Permission } from '../../../package';

/**
 * Every permission, of the whole application or of one of its parts: what to ask Keto for it, and which relations give it
 */
export const PERMISSIONS: { permission: Permission; area?: Area; check: string; given: RegExp }[] = [
    { permission: 'use', check: 'use', given: /^app\.use$/ },
    { permission: 'configure', check: 'configure', given: /^app\.configure$/ },
    { permission: 'members', check: 'manageMembers', given: /^app\.manage_members$/ },
    ...(Object.keys(AREAS) as Area[]).map((area) => ({
        permission: `${area}:manage` as Permission,
        area,
        check: 'update',
        given: /^(editors|owners)_/,
    })),
];
