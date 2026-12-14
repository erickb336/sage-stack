import { programName, GIT_VALUE } from "./command-policy.mjs";
import { isAbsolute } from "node:path";

const CURL_FILE = new Set("output dump-header cookie-jar trace trace-ascii stderr libcurl etag-save alt-svc hsts ssl-sessions output-dir write-out config".split(" "));
const CURL_REMOTE = new Set("remote-name remote-name-all remote-header-name".split(" "));
const CURL_SHORT = { o: "output", D: "dump-header", c: "cookie-jar", w: "write-out", K: "config" };
const CURL_VALUE = new Set("url user user-agent header proxy-header data data-ascii data-binary data-raw data-urlencode json form form-string request request-target referer cookie range upload-file max-time connect-timeout retry retry-delay retry-max-time proxy proxy-user noproxy cacert capath cert key pass resolve connect-to unix-socket interface variable url-query".split(" "));
const CURL_FLAG = new Set("create-dirs xattr silent show-error location location-trusted fail fail-with-body head include show-headers verbose insecure compressed globoff get disable no-progress-meter progress-bar version help http1.0 http1.1 http2 http2-prior-knowledge http3 ipv4 ipv6 next".split(" "));
const GIT_VALUE_OPTION = /^(?:--grep|--grep-reflog|--author|--committer|--since|--after|--until|--before|--format|--date|--encoding|--diff-filter|--find-object|--src-prefix|--dst-prefix|--line-prefix|--output-indicator-new|--output-indicator-old|--output-indicator-context|--word-diff-regex|--diff-algorithm|--anchored|--order-file|--rotate-to|--skip-to|--max-count|--skip|-S|-G|-L|-O|-n)$/;
const GIT_FLAGS = new Set("--no-index --stat --numstat --shortstat --name-only --name-status --check --raw --patch --no-patch --oneline --all --no-ext-diff --no-color --color --no-prefix --relative --reverse --text --binary --exit-code --quiet --no-renames --find-renames --find-copies --ignore-space-change --ignore-all-space --ignore-space-at-eol --ignore-blank-lines -p -s -w -b -a -R".split(" "));
const gitOutput = arg => /^--o(?:u(?:t(?:p(?:u(?:t)?)?)?)?)?(?:=|$)/.test(arg);

export function optionsOf(args, short = "", long = []) {
  const operands = [], values = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--") { operands.push(...args.slice(i + 1)); break; }
    if (arg.startsWith("--")) {
      const equals = arg.indexOf("="), name = arg.slice(2, equals < 0 ? undefined : equals);
      values[name] = equals >= 0 ? arg.slice(equals + 1) : long.includes(name) ? args[++i] : true;
    } else if (arg.startsWith("-") && arg !== "-") {
      for (let k = 1; k < arg.length; k++) {
        if (!short.includes(arg[k])) { values[arg[k]] = true; continue; }
        values[arg[k]] = k < arg.length - 1 ? arg.slice(k + 1) : args[++i];
        break;
      }
    } else operands.push(arg);
  }
  return { operands, values };
}
export const given = (...values) => values.find((value) => typeof value === "string");
const local = (to) => to !== undefined && !/^(?:scp:\/\/|[^/]*:)/.test(to);

const OPENSSL_OUT = /^(?:out|keyout|writerand|outdir|outpubkey|certsout|sess_out|keylogfile|msgfile|reqout|reqout_only|rspout|respout)(?:=(.*))?$/;
function opensslTargets(args) {
  const targets = [];
  let unknown = false;
  for (let i = 1; i < args.length; i++) {
    if (args[i] === "--") break;
    if (!args[i].startsWith("-") || args[i] === "-") continue;
    const option = args[i].replace(/^--?/, ""), out = OPENSSL_OUT.exec(option);
    if (out) {
      const value = out[1] ?? args[++i];
      if (value === undefined) unknown = true;
      else if (value !== "-") targets.push(value);
    } else if (/^(?:in|inform|outform|hmac|mac|macopt|sigopt|signature|verify|prverify|passin|passout|inkey|keyform|digest|provider|provider-path|propquery|engine)$/.test(option)) i++;
    else if (!/^(?:hex|binary|r|c|list|help|debug|text|noout|md4|md5|sha1|sha224|sha256|sha384|sha512|sha512-224|sha512-256|sha3-224|sha3-256|sha3-384|sha3-512|shake128|shake256|blake2b512|blake2s256|ripemd160|sm3)$/.test(option)) unknown = true;
  }
  return targets.length || !unknown ? targets : true;
}

const WGET_VALUE = "output-document directory-prefix output-file append-output input-file base tries timeout wait waitretry quota level accept reject domains exclude-domains include-directories exclude-directories user-agent execute header user password http-user http-password ftp-user ftp-password post-data post-file body-data body-file method referer load-cookies save-cookies warc-file cut-dirs default-page bind-address limit-rate dns-timeout connect-timeout read-timeout ca-certificate ca-directory certificate private-key".split(" ");
function wgetTargets(args) {
  const { operands, values } = optionsOf(args, "aOoPtTwUeiBlARDIXQ", WGET_VALUE);
  const logs = [values.o, values.a, values["output-file"], values["append-output"], values["save-cookies"]].filter((value) => typeof value === "string");
  if (!operands.length && given(values.i, values["input-file"]) === undefined) return logs;
  const document = given(values.O, values["output-document"]);
  return [...logs, ...(document === "-" ? [] : [document ?? given(values.P, values["directory-prefix"]) ?? "."])];
}
const SQLITE_VALUE = /^--?(?:cmd|separator|newline|nullvalue|init|vfs|mmap|maxsize|escape)$/;
function sqliteTargets(args) {
  let file, readonly = false;
  for (let i = 0; i < args.length; i++) {
    if (/^--?readonly$/.test(args[i])) readonly = true;
    else if (SQLITE_VALUE.test(args[i])) i++;
    else if (file === undefined && (!args[i].startsWith("-") || args[i] === "-")) file = args[i];
  }
  return readonly || file === undefined || file === "" || file === ":memory:" ? [] : [file];
}

export const OUTPUT_TARGETS = {
  ditto: (args) => { const { operands } = optionsOf(args, "", ["arch", "bom", "zlibCompressionLevel"]); return operands.length > 1 ? operands.slice(-1) : []; },
  scp: (args) => { const to = optionsOf(args, "cFiJloPSDX").operands; return to.length > 1 && local(to.at(-1)) ? to.slice(-1) : []; },
  wget: wgetTargets, sqlite3: sqliteTargets, openssl: opensslTargets,
};

export function curlTargets(args) {
  const files = [], dirs = [], remote = new Set();
  let part = 0, unknown = false;
  const take = (name, value) => {
    if (value === undefined || name === "config") unknown = true;
    else if (name === "output-dir") dirs[part] = value;
    else if (name === "write-out") unknown ||= /%output\{/i.test(value);
    else files.push({ value, part, output: name === "output" });
  };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--") break;
    if (arg.startsWith("--")) {
      const equals = arg.indexOf("="), name = arg.slice(2, equals < 0 ? undefined : equals);
      if (name === "next") part++;
      if (CURL_REMOTE.has(name)) remote.add(part);
      else if (CURL_FILE.has(name)) take(name, equals < 0 ? args[++i] : arg.slice(equals + 1));
      else if (CURL_VALUE.has(name)) { if (equals < 0) i++; }
      else if (!CURL_FLAG.has(name)) unknown = true;
    } else if (arg.startsWith("-") && arg !== "-") {
      for (let k = 1; k < arg.length; k++) {
        const flag = arg[k];
        if (flag === ":") part++;
        if (flag === "O" || flag === "J") { remote.add(part); continue; }
        if (Object.hasOwn(CURL_SHORT, flag)) { take(CURL_SHORT[flag], k < arg.length - 1 ? arg.slice(k + 1) : args[++i]); break; }
        if ("AHdbFueXrTumxUPzCYytEQ".includes(flag)) { if (k === arg.length - 1) i++; break; }
        if (!"sSLfIvkiGgqN#Vh012346BZ:".includes(flag)) { unknown = true; break; }
      }
    }
  }
  const targets = files.flatMap(({ value, part, output }) => {
    const dir = output ? dirs[part] : undefined;
    if (value === "-") return [];
    if (dir !== undefined) return [`${dir.replace(/\/+$/, "")}/${value}`];
    return /^\/dev\/(?:null|stdout|stderr)$/.test(value) ? [] : [value];
  });
  for (const each of remote) targets.push(dirs[each] ?? ".");
  return targets.length || !unknown ? targets : true;
}

export function outputDispatchWrites(entry) {
  if (entry.wrapper) return false;
  const name = programName(entry.run.word);
  if (name === "openssl") { const targets = opensslTargets(entry.run.args); return targets === true || targets.length > 0; }
  if (Object.hasOwn(OUTPUT_TARGETS, name)) return true;
  return gitOutputEvidence(entry)?.writes ?? false;
}

export function gitOutputEvidence(entry) {
  if (entry.wrapper || programName(entry.run.word) !== "git") return undefined;
  const args = entry.run.args, targets = [];
  let complete = entry.run.word === "git", writes = false;
  let i = 0;
  while (args[i]?.startsWith("-")) {
    if (args[i] !== "-C" || args[i + 1] === undefined) complete = false;
    i += GIT_VALUE.test(args[i]) ? 2 : 1;
  }
  if (!["diff", "show", "log"].includes(args[i++])) return undefined;
  let unknownOption = false;
  for (; i < args.length; i++) {
    if (args[i] === "--") {
      if (unknownOption) { unknownOption = false; continue; }
      break;
    }
    if (gitOutput(args[i])) {
      writes = true;
      const exact = /^--output(?:=|$)/.test(args[i]), equals = args[i].indexOf("=");
      const target = equals < 0 ? args[++i] : args[i].slice(equals + 1);
      if (!exact || !target || !isAbsolute(target) || /[$`*?\[\]{}~!]/.test(target)) complete = false;
      else targets.push(target);
      unknownOption = false;
      continue;
    }
    unknownOption = /^-[^=]+$/.test(args[i]) && !GIT_FLAGS.has(args[i]);
    if (GIT_VALUE_OPTION.test(args[i])) {
      if (args[++i] === undefined) complete = false;
      unknownOption = false;
    } else if (args[i].startsWith("-") && !GIT_FLAGS.has(args[i]) && !GIT_VALUE_OPTION.test(args[i].split("=", 1)[0])) complete = false;
  }
  return { writes, targets: complete ? targets : undefined };
}

const GH_VALUE = /^(?:-[uDOpAnRc]|--(?:upstream-remote-name|dir|output|pattern|archive|name|repo|codespace|profile|repo-owner|fork-name|remote-name|org|hostname))$/;
const cloneFolder = (repo) => repo.replace(/\/+$/, "").split(/[/:]/).pop().replace(/\.git$/, "");
export function ghTargets(args) {
  const words = [], values = {};
  let clone = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--") break;
    if (!arg.startsWith("-") || arg === "-") { words.push(arg); continue; }
    const equals = arg.indexOf("="), long = arg.startsWith("--");
    const name = long ? arg.slice(0, equals < 0 ? undefined : equals) : arg.slice(0, 2);
    if (name === "--clone" || (arg === "-c" && words[0] === "repo" && words[1] === "create")) { clone = equals < 0 || !/^false$/i.test(arg.slice(equals + 1)); continue; }
    if (!GH_VALUE.test(name)) continue;
    const value = long ? (equals < 0 ? args[++i] : arg.slice(equals + 1)) : arg.length > 2 ? arg.slice(arg[2] === "=" ? 3 : 2) : args[++i];
    values[name] = value ?? "";
  }
  const [group = "", command = "", ...operands] = words;
  if (/^(?:extension|extensions|ext)$/.test(group)) return /^(?:install|upgrade|remove|rm|create)$/.test(command) || [];
  const option = (short, long) => values[short] ?? values[long];
  const key = `${group} ${command}`;
  if (/^(?:repo|gist) clone$/.test(key)) {
    if (operands.length > 1) return [operands[1]];
    return operands.length ? [cloneFolder(operands[0])] : [];
  }
  if (key === "repo fork") return !clone ? [] : operands.length ? [values["--fork-name"] ?? cloneFolder(operands[0])] : ["."];
  if (key === "repo create") return clone ? [operands.length ? cloneFolder(operands[0]) : "."] : [];
  if (key === "run download") return [option("-D", "--dir") ?? "."];
  if (key === "release download") {
    const output = option("-O", "--output");
    return output === "-" ? [] : [output ?? option("-D", "--dir") ?? "."];
  }
  if (key === "attestation download") return ["."];
  if (/^(?:codespace|cs) cp$/.test(key)) return operands.length > 1 && !operands.at(-1).startsWith("remote:") ? [operands.at(-1)] : [];
  return [];
}
