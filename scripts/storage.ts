// Run from the Fern repo root. Uses the R2_ settings in .env, or those given in front of the command.
//   npx tsx --conditions=react-server scripts/storage.ts check
//   npx tsx --conditions=react-server scripts/storage.ts delete-account <user id> [--yes]
import { config } from "dotenv";
import { accountFolder, deleteFile, deleteFolder, listFolder, readFile, saveFile, storageReady } from "../src/server/storage";

config({ quiet: true });
const [command, userId, ...flags] = process.argv.slice(2);

async function check() {
  const key = `${accountFolder("storage-check")}${Date.now()}.txt`;
  await saveFile(key, new TextEncoder().encode("Fern"), "text/plain");
  console.log("Saved a test file");
  const read = await readFile(key);
  if (!read || new TextDecoder().decode(read) !== "Fern") throw new Error("The test file did not come back as it was saved");
  console.log("Read it back");
  await deleteFile(key);
  if (await readFile(key)) throw new Error("The test file is still there after deleting it");
  console.log("Deleted it");
}

/** The database does not know these files, so deleting an account there leaves them behind. */
async function deleteAccount() {
  if (!/^[\w-]+$/.test(userId ?? "")) throw new Error("Give the account's user id");
  const files = await listFolder(accountFolder(userId));
  if (!files.length) return console.log("This account has no files");
  if (!flags.includes("--yes")) return console.log(`This account has ${files.length === 1000 ? "1,000 or more" : files.length} files. Add --yes to delete them for good`);
  console.log(`Deleted ${await deleteFolder(accountFolder(userId))} files`);
}

async function main() {
  if (!storageReady()) throw new Error("Set the four R2_ settings first");
  console.log(`Bucket: ${process.env.R2_BUCKET}`);
  if (command === "check") return check();
  if (command === "delete-account") return deleteAccount();
  throw new Error("Use check, or delete-account <user id>");
}
main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
