/** SQL: who it is. `detail` is null in most of them, which have a name that nobody else has */
export const artistColumns = (table: string) => `${table}.id, ${table}.name, nullif(${table}.detail, '') as detail`;

/** SQL: the same, as a JSON */
export const artistJson = (table: string) =>
    `json_strip_nulls(json_build_object('id', ${table}.id, 'name', ${table}.name, 'detail', nullif(${table}.detail, '')))`;
