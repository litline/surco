import { inject, injectable } from 'inversify';

import { Habit, HabitSummary, Song, Songs } from '../../../package';

import { withoutNulls } from '../../catalog/functions/without-nulls.function';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { RANKED } from '../consts/rankings.const';
import { SEEN_TRACKS, SONG_COLUMNS, TRACK_SEEN } from '../consts/seen.const';
import { IHabitService } from '../interfaces/music.service.interface';

const MOST = 30;
/** With fewer songs, they are not in the first screen */
const ENOUGH = 5;

/** No song can be in both at once */
const HABITS: Record<Habit, string> = {
    repeat: 'max(day) > current_date - 30 and sum(times) filter (where day > current_date - 30) >= 2',
    forgotten: 'max(day) < current_date - 60 and sum(times) >= 4',
};
const POINTS: Record<Habit, string> = {
    repeat: 'sum(times) filter (where day > current_date - 30)',
    forgotten: 'sum(times)',
};

@injectable()
export class HabitService implements IHabitService {
    constructor(@inject(DatabaseTokens.IDatabase) private readonly database: IDatabase) {}

    public async all(userId: string): Promise<HabitSummary[]> {
        const habits = await Promise.all(
            (Object.keys(HABITS) as Habit[]).map(async (id) => ({ id, songs: (await this.one(userId, id)).songs })),
        );

        return habits
            .filter(({ songs }) => songs.length >= ENOUGH)
            .map(({ id, songs }) => {
                const coverId = songs.find(({ album }) => album.coverId)?.album.coverId;

                return { id, tracks: songs.length, ...(coverId && { coverId }) };
            });
    }

    public async one(userId: string, habit: Habit): Promise<Songs> {
        const songs = await this.database.query<Song>(
            `select ${SONG_COLUMNS} from ${SEEN_TRACKS} join (
                select file_id, ${POINTS[habit]} as points, max(last_at) as tie from plays
                where user_id = $1 group by file_id having ${HABITS[habit]}
             ) as mine using (file_id)
             where ${TRACK_SEEN} order by ${RANKED} limit $2`,
            [userId, MOST],
        );

        return { songs: songs.map((song) => withoutNulls(song)), more: false };
    }
}
