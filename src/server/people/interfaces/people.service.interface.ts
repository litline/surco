export interface IUser {
    /** Identity of Ory */
    id: string;
    name: string;
    email?: string;
}

export interface IPeopleService {
    /** Whoever has just entered */
    save(user: IUser): Promise<void>;
}
