import { isApp } from './is-app.function';

/** What the app of Android puts in the page to talk about the car (`native/android/kotlin/src/main/java/Pages.kt`) */
export interface ICarLine {
    postMessage(text: string): void;
    addEventListener(type: 'message', listener: (event: { data: string }) => void): void;
}

/** Only in the app of Android, from the version that knows of cars */
export const carLine = () => (globalThis as { surcoCar?: ICarLine }).surcoCar;

/** The page that nobody sees: the car opened it, without the app. It has the line, and nothing else of the app */
export const isAlone = () => !isApp() && !!carLine();
