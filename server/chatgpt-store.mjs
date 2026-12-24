const conflictCodes = new Set([
  "auth_required",
  "revision_conflict",
  "linked_record",
  "invalid_data",
]);

export class PluginError extends Error {}

export function createPluginStore(pool) {
  return async (identity, work) => {
    const client = await pool.connect();
    let releaseError;
    try {
      await client.query("begin");
      await client.query("select set_config('request.jwt.claims', $1, true)", [
        JSON.stringify(identity),
      ]);
      // A failure in a write or the authorization guard rolls back all changes.
      const { rows } = await client.query(
        "select dayflow_plugin.read_records() as records",
      );
      const records = rows[0].records.filter((row) => row.data);
      const result = await work(records, async (ops) => {
        const { rows } = await client.query(
          "select dayflow_plugin.write_records($1::jsonb) as revision",
          [JSON.stringify(ops)],
        );
        const revision = Number(rows[0].revision);
        if (!Number.isSafeInteger(revision) || revision <= 0)
          throw Error("invalid_revision");
        return revision;
      });
      await client.query("commit");
      return result;
    } catch (error) {
      try {
        await client.query("rollback");
      } catch (rollbackError) {
        releaseError = rollbackError;
      }
      if (conflictCodes.has(error.message))
        throw new PluginError(error.message);
      throw error;
    } finally {
      client.release(releaseError);
    }
  };
}
