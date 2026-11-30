import pg from 'pg';

// DATE (OID 1082) como texto 'YYYY-MM-DD' en vez de objeto Date,
// para no sufrir corrimientos por zona horaria
pg.types.setTypeParser(1082, value => value);

export function createPool(connectionString) {
    return new pg.Pool({ connectionString, max: 10 });
}
