export const config = {
  port: Number(process.env.PORT || 4567),
  databaseUrl:
    process.env.DATABASE_URL || 'postgres://traveler:traveler@127.0.0.1:5433/traveler',
  poolMax: Number(process.env.PG_POOL_MAX || 20),
};
