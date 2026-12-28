/** Where the server has a cover. They never change: another image is another cover */
export const coverUrl = (id: string | undefined, size: 'large' | 'small' = 'large') =>
    id && `/api/covers/${id}/${size}`;
