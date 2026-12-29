import { inject, injectable } from 'inversify';

import { Habit, HabitSummary, Song, Songs } from '../../../package';

import { withoutNulls } from '../../catalog/functions/without-nulls.function';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { ITasteService, Suggested } from '../../taste/interfaces/taste.service.interface';
import { TasteTokens } from '../../taste/taste.tokens';

import { RANKED } from '../consts/rankings.const';
import { SEEN_TRACKS, SONG_COLUMNS, TRACK_SEEN } from '../consts/seen.const';
import { IHabitService } from '../interfaces/music.service.interface';

const MOST = 30;
/** With fewer songs, they are not in the first screen */
const ENOUGH = 5;
/** Artists that say what a mix has */
const NAMED = 3;

/** What the plays say by themselves. The others are of the recommendations */
type Counted = Exclude<Habit, Suggested>;

/** No song can be in both at once */
const HABITS: Record<Counted, string> = {
    repeat: 'max(day) > current_date - 30 and sum(times) filter (where day > current_date - 30) >= 2',
    forgotten: 'max(day) < current_date - 60 and sum(times) >= 4',
};
const POINTS: Record<Counted, string> = {
    repeat: 'sum(times) filter (where day > current_date - 30)',
    forgotten: 'sum(times)',
};

const isCounted = (habit: Habit): habit is Counted => habit in HABITS;

@injectable()
export class HabitService implements IHabitService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(TasteTokens.ITasteService) private readonly taste: Pick<ITasteService, 'of'>,
    ) {}

    public async all(userId: string): Promise<HabitSummary[]> {
        const [suggested, ...counted] = await Promise.all([
            this.suggested(userId),
            ...(Object.keys(HABITS) as Counted[]).map(async (id) => ({ id, songs: (await this.one(userId, id)).songs })),
        ]);

        return [
            ...counted
                .filter(({ songs }) => songs.length >= ENOUGH)
                .map(({ id, songs }) => {
                    const coverId = songs.find(({ album }) => album.coverId)?.album.coverId;

                    return { id, tracks: songs.length, ...(coverId && { coverId }) };
                }),
            ...suggested,
        ];
    }

    public async suggested(userId: string): Promise<HabitSummary[]> {
        const { lists } = await this.taste.of(userId);
        const [seen, names] = await Promise.all([
            this.database.query<{ id: string }>(
                `select file_id as id from ${SEEN_TRACKS} where file_id = any($1::uuid[]) and ${TRACK_SEEN}`,
                [lists.flatMap(({ songs }) => songs)],
            ),
            this.database.query<{ id: string; name: string }>('select id, name from artists where id = any($1::uuid[])', [
                lists.flatMap(({ artists }) => artists.slice(0, NAMED)),
            ]),
        ]);
        const there = new Set(seen.map(({ id }) => id));
        const nameOf = new Map(names.map(({ id, name }) => [id, name]));

        return lists.flatMap(({ id, songs, artists, coverId }) => {
            const tracks = songs.filter((song) => there.has(song)).length;
            const about = artists.slice(0, NAMED).flatMap((artist) => nameOf.get(artist) ?? []);

            return tracks < ENOUGH ? [] : [{ id, tracks, ...(coverId && { coverId }), ...(about.length && { about }) }];
        });
    }

    public async one(userId: string, habit: Habit): Promise<Songs> {
        const songs = await (isCounted(habit) ? this.count(userId, habit) : this.suggest(userId, habit));

        return { songs: songs.map((song) => withoutNulls(song)), more: false };
    }

    private count(userId: string, habit: Counted) {
        return this.database.query<Song>(
            `select ${SONG_COLUMNS} from ${SEEN_TRACKS} join (
                select file_id, ${POINTS[habit]} as points, max(last_at) as tie from plays
                where user_id = $1 group by file_id having ${HABITS[habit]}
             ) as mine using (file_id)
             where ${TRACK_SEEN} order by ${RANKED} limit $2`,
            [userId, MOST],
        );
    }

    private async suggest(userId: string, habit: Suggested) {
        const { lists } = await this.taste.of(userId);

        return this.database.query<Song>(
            `select ${SONG_COLUMNS} from ${SEEN_TRACKS}
             join unnest($1::uuid[]) with ordinality as wanted (id, place) on wanted.id = file_id
             where ${TRACK_SEEN} order by place`,
            [lists.find(({ id }) => id === habit)?.songs ?? []],
        );
    }
}
