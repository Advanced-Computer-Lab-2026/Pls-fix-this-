// `npm run chroma`: starts the Chroma server that holds the chatbot's knowledge base, with its data
// in server/chroma-data/ (git-ignored). Extra arguments are passed on: `npm run chroma -- --port 8001`.
//
// Why not chromadb's own `chroma` command: in chromadb 3.5 it refuses Windows x64 ("Only ARM64 is
// supported"), although the package installs a Windows x64 server (chromadb-js-bindings-win32-x64-msvc)
// and no ARM64 one. This starts the installed server exactly the way that command does.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const dataDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'chroma-data');

// The servers chromadb installs (its optionalDependencies), one per platform
const SERVERS = {
  'darwin-arm64': 'chromadb-js-bindings-darwin-arm64',
  'darwin-x64': 'chromadb-js-bindings-darwin-x64',
  'linux-arm64': 'chromadb-js-bindings-linux-arm64-gnu',
  'linux-x64': 'chromadb-js-bindings-linux-x64-gnu',
  'win32-x64': 'chromadb-js-bindings-win32-x64-msvc',
};

const platform = `${process.platform}-${process.arch}`;
const serverPackage = SERVERS[platform];
if (!serverPackage) {
  console.error(`Chroma has no server for ${platform}. Run Chroma another way (Docker: chromadb/chroma) and set CHROMA_URL.`);
  process.exit(1);
}

let server;
try {
  server = require(serverPackage);
} catch {
  console.error(`${serverPackage} is not installed. Run npm install in server/.`);
  process.exit(1);
}

process.on('SIGINT', () => process.exit(0));
server.cli(['chroma', 'run', '--path', dataDir, ...process.argv.slice(2)]);
