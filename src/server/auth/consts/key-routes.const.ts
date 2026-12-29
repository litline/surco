const ID = '[\\da-f]{8}(?:-[\\da-f]{4}){3}-[\\da-f]{12}';

/**
 * All that can be asked with a key: to bring files, and to make a draft with them. The rest needs somebody in front of a
 * screen, so a new route is closed until it is written here
 */
const KEY_ROUTES: [string, RegExp][] = [
    ['GET', /^\/api\/catalog\/vocabulary$/],
    ['POST', /^\/api\/catalog\/albums$/],
    ['POST', /^\/api\/uploads$/],
    ['POST', /^\/api\/uploads\/known$/],
    ['POST', new RegExp(`^/api/uploads/${ID}/complete$`)],
    ['GET', /^\/api\/connections$/],
    ['POST', /^\/api\/connections$/],
    // Who brings the music of the links
    ['POST', /^\/api\/imports\/next$/],
    ['PATCH', new RegExp(`^/api/imports/${ID}$`)],
];

export const isForKeys = (method: string, url: string) =>
    KEY_ROUTES.some(([one, path]) => one === method && path.test(url.split('?')[0]));
