/**
 * How an artist is called when there may be others with its name: `Nirvana (Reino Unido)`. There are never two with the
 * same label, so it is enough to say who it is wherever there is only text
 */
export const labelOf = ({ name, detail }: { name: string; detail?: string | null }) => (detail ? `${name} (${detail})` : name);
