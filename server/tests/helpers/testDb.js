// Test helper: connects to the isolated Timeplex_test database and guards every write, delete and drop
import 'dotenv/config';
import mongoose from 'mongoose';

export const TEST_DB_NAME = 'Timeplex_test';

// Written before anything else, so leftovers of an aborted run can be told apart from someone else's data
const MARKER_COLLECTION = 'testRunMarker';
const MARKER_ID = 'server/tests';

// How many commands the driver sent to each database: the evidence of what a run touched
const commandCounts = {};

function recordCommand(event) {
  const counts = (commandCounts[event.databaseName] ??= {});
  counts[event.commandName] = (counts[event.commandName] || 0) + 1;
}

// Connection strings hold credentials, so they are cut out of any error text before it is shown
function redact(text) {
  return String(text).replace(/mongodb(\+srv)?:\/\/\S+/gi, 'mongodb://<redacted>');
}

// TEST_MONGO_URI (e.g. a local MongoDB) is used when set; otherwise the cluster in MONGO_URI
export function uriSource() {
  return process.env.TEST_MONGO_URI ? 'TEST_MONGO_URI' : 'MONGO_URI';
}

// Same server, credentials and options as the source URI; only the database name is replaced
export function buildTestUri() {
  const source = uriSource();
  if (!process.env[source]) throw new Error('Neither TEST_MONGO_URI nor MONGO_URI is set');
  // Swaps the path between the host list and the options. Done on the text, since a standard
  // (non-SRV) URI lists several hosts ("h1:27017,h2:27017"), which new URL() refuses.
  const match = /^(mongodb(?:\+srv)?:\/\/[^/?]+)(\/[^?]*)?(\?.*)?$/i.exec(process.env[source].trim());
  if (!match) throw new Error(`${source} is not a valid connection string`);
  return `${match[1]}/${TEST_DB_NAME}${match[3] ?? ''}`;
}

// Throws unless the connection is open on the test database. Runs before every write, delete and drop.
export function assertTestDb(connection = mongoose.connection) {
  const { name, readyState, db } = connection;
  if (readyState !== 1) throw new Error(`Not connected to ${TEST_DB_NAME}`);
  if (name !== TEST_DB_NAME || db?.databaseName !== TEST_DB_NAME) {
    throw new Error(`Refusing to touch database "${name}": tests may only use ${TEST_DB_NAME}`);
  }
}

// A database that already holds collections is only ours to clear if an earlier run left its marker
async function claimTestDb() {
  assertTestDb();
  const { db } = mongoose.connection;
  const names = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name);
  const marker = await db.collection(MARKER_COLLECTION).findOne({ _id: MARKER_ID });
  if (names.length && !marker) {
    throw new Error(
      `${TEST_DB_NAME} already holds collections this suite did not create (${names.join(', ')}); ` +
        'refusing to clear it'
    );
  }
  assertTestDb();
  await db
    .collection(MARKER_COLLECTION)
    .updateOne({ _id: MARKER_ID }, { $set: { startedAt: new Date() } }, { upsert: true });
}

// Connects mongoose itself (never through the app's connectDB) and never falls back to another database
export async function connectTestDb() {
  const connecting = mongoose.connect(buildTestUri(), {
    monitorCommands: true,
    serverSelectionTimeoutMS: 30000,
    // Nothing may be written before the database is claimed; buildIndexes() does this work afterwards
    autoCreate: false,
    autoIndex: false,
  });
  // Listening from the start, so every command of the run is counted
  const earlyClient = mongoose.connection.getClient();
  earlyClient?.on('commandStarted', recordCommand);
  try {
    await connecting;
  } catch (err) {
    throw new Error(`Could not connect to ${TEST_DB_NAME} (via ${uriSource()}): ${redact(err.message)}`);
  }
  if (!earlyClient) mongoose.connection.getClient().on('commandStarted', recordCommand);
  try {
    await claimTestDb();
  } catch (err) {
    // Left disconnected, so no later call can write to or drop a database this run does not own
    await mongoose.disconnect();
    throw err;
  }
}

// Creates every registered model's collection and indexes; unique indexes are enforced once it resolves
export async function buildIndexes() {
  for (const model of Object.values(mongoose.connection.models)) {
    assertTestDb();
    await model.createCollection();
    await model.createIndexes();
  }
}

// A copy of the per-database command counts, e.g. { Timeplex_test: { find: 12, insert: 4 } }
export function commandsByDatabase() {
  return structuredClone(commandCounts);
}

// Empties every collection but keeps the indexes and the marker, so each run starts from a clean database
export async function clearTestDb() {
  assertTestDb();
  for (const collection of await mongoose.connection.db.collections()) {
    if (collection.collectionName === MARKER_COLLECTION) continue;
    assertTestDb();
    await collection.deleteMany({});
  }
}

// Drops the test database, checks nothing is left behind, then disconnects
export async function dropTestDb() {
  // Never connected, or the database was not ours to claim: there is nothing this run may drop
  if (mongoose.connection.readyState === 0) return null;
  assertTestDb();
  let method = 'dropDatabase';
  try {
    await mongoose.connection.dropDatabase();
  } catch (err) {
    // A user allowed to drop collections but not databases: an empty database no longer exists
    method = `dropping each collection (dropDatabase failed: ${redact(err.message)})`;
    for (const collection of await mongoose.connection.db.collections()) {
      assertTestDb();
      await collection.drop();
    }
  }
  assertTestDb();
  const left = await mongoose.connection.db.listCollections({}, { nameOnly: true }).toArray();
  await mongoose.disconnect();
  if (left.length) {
    throw new Error(`${TEST_DB_NAME} still has collections: ${left.map((c) => c.name).join(', ')}`);
  }
  return { source: uriSource(), method, commands: commandsByDatabase() };
}
