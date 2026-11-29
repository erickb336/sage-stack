import { quietBoard } from "./quiet-board.mjs";
import { boardCommandPort } from "./board-port.mjs";

const server = quietBoard({ sources: [{ id: "sample", path: process.argv[2] }], port: await boardCommandPort(), app: null });
await server.start();
await server.ready();
await server.close();
process.stdout.write("closed\n");
