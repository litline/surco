import { Habit, HabitSummary } from '@package';

const HABITS: readonly string[] = ['repeat', 'forgotten', 'discover', 'mix1', 'mix2', 'mix3', 'mix4'] satisfies Habit[];

/** What comes from what this person listens to is shown, and kept in the device, as one more list with this id */
export const isHabit = (id: string): id is Habit => HABITS.includes(id);

/** What a mix has is said with who plays in it. The others are always the same */
export const lineOf = ({ id, about = [] }: HabitSummary) =>
    about.length
        ? { key: 'mine.habits.about', params: { names: about.join(', ') } }
        : { key: `mine.habits.${id}Text`, params: {} };
