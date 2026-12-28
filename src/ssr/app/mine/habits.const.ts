import { Habit } from '@package';

const HABITS: readonly string[] = ['repeat', 'forgotten'] satisfies Habit[];

/** What comes from what this person listens to is shown, and kept in the device, as one more list with this id */
export const isHabit = (id: string): id is Habit => HABITS.includes(id);
