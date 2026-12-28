/** What the car shows. A place that opens, or something that plays */
export interface ICarItem {
    id: string;
    title: string;
    text?: string;
    /** Id of its cover */
    cover?: string;
    /** It has more things inside */
    opens?: boolean;
    /** The ones with the same one go together, under this title */
    group?: string;
}

/** What the car asks. The answer goes with the same `id` */
export type CarQuestion = { id: number } & (
    | { type: 'browse'; place: string }
    | { type: 'cover'; cover: string }
    | { type: 'find'; text: string }
    | { type: 'play'; item: string }
    | { type: 'say'; text: string }
);

export type CarAnswer = { items: ICarItem[] } | { image: string } | { done: true };

/** Why there is no answer. The car shows it with the words of `car.problems` */
export type CarProblem = 'error' | 'forbidden' | 'login' | 'nothing' | 'offline';
