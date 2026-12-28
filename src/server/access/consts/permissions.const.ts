import { Area, AREAS, Permission } from '../../../package';

/** Every permission, and what to ask Keto for it: of the whole application, and of each of its parts */
export const PERMISSIONS: { permission: Permission; area?: Area; check: string }[] = [
    { permission: 'use', check: 'use' },
    { permission: 'configure', check: 'configure' },
    { permission: 'members', check: 'manageMembers' },
    ...(Object.keys(AREAS) as Area[]).map((area) => ({
        permission: `${area}:manage` as Permission,
        area,
        check: 'update',
    })),
];
