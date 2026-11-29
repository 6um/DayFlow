import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { realpath } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

export async function openLocalDatabase(directory) {
  await mkdir(directory, { recursive: true });
  const lock = (await realpath(directory)) + ".lock";
  try {
    await writeFile(lock, String(process.pid), { flag: "wx" });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    let owner;
    try {
      owner = Number(await readFile(lock, "utf8"));
    } catch (readError) {
      throw readError;
    }
    if (!Number.isSafeInteger(owner) || owner <= 0)
      throw Error(`DayFlow database lock is invalid: ${lock}`);
    try {
      process.kill(owner, 0);
    } catch (probeError) {
      if (probeError.code !== "ESRCH") throw probeError;
      throw Error(
        `DayFlow database lock belongs to stopped process ${owner}: ${lock}. Check that no server is running before removing this lock.`,
      );
    }
    throw Error(
      `DayFlow database is already in use by process ${owner}. Stop the existing server before starting another one.`,
    );
  }
  const db = new PGlite(directory);
  try {
    await db.waitReady;
  } catch (error) {
    await unlink(lock);
    throw error;
  }
  let closing;
  return {
    db,
    close: () =>
      (closing ??= (async () => {
        await db.close();
        await unlink(lock);
      })()),
  };
}
