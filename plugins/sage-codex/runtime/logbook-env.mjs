import { homedir } from "node:os";
import { join } from "node:path";

export const legacyRoots = (env) => (env.SAGE_HOME ? [env.SAGE_HOME] : [
  { provider: "claude", path: join(env.CLAUDE_CONFIG_DIR || join(env.HOME || homedir(), ".claude"), "sage") },
  { provider: "codex", path: join(env.CODEX_HOME || join(env.HOME || homedir(), ".codex"), "sage") },
]);
