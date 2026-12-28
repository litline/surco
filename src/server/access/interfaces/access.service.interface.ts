import { Permission, Profile } from '../../../package';

export interface IAccessService {
    /** Everything someone can do: nothing without `use`, and all of it with `configure` */
    permissions(userId: string): Promise<ReadonlySet<Permission>>;
    /** The profiles there are now, and who has them. What was remembered of anybody is forgotten */
    profiles(): Promise<{ application: string; profiles: Profile[] }>;
}
