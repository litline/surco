import { Permission } from '../../../package';

export interface IAccessService {
    /** Everything someone can do: nothing without `use`, and all of it with `configure` */
    permissions(userId: string): Promise<ReadonlySet<Permission>>;
}
