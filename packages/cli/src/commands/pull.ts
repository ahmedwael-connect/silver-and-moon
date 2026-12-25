import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
  type Stats,
} from "node:fs";
import { relative, resolve, sep } from "node:path";
import { ExportPackageResponseSchema, SmappPackageSchema, type SmappPackage } from "@erp/shared";
import { decompileSmappToTs } from "@silvermoon/sdk";
import { normalizeServerUrl } from "./diff.js";

export interface PullOptions {
  readonly source: string;
  readonly outDir?: string;
  readonly url?: string;
  readonly token?: string;
  readonly fetchFn?: typeof fetch;
}

export interface PullResult {
  readonly outDir: string;
  readonly filesWritten: readonly string[];
  readonly pkg: SmappPackage;
}

function safeLstat(targetPath: string): Stats | null {
  try {
    return lstatSync(targetPath);
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") {
      return null;
    }
    throw err;
  }
}

function assertInsideOutDir(outDir: string, filePath: string): void {
  const normalizedBase = outDir.endsWith(sep) ? outDir : `${outDir}${sep}`;
  if (filePath !== outDir && !filePath.startsWith(normalizedBase)) {
    throw new Error(`Path traversal detected: refusing to write "${filePath}" outside "${outDir}"`);
  }
}

function assertNoSymlinkEscape(realOutDir: string, absPath: string): void {
  assertInsideOutDir(realOutDir, absPath);
  const rel = relative(realOutDir, absPath);
  if (!rel || rel === ".") {
    throw new Error(`Invalid output file path "${absPath}" inside "${realOutDir}"`);
  }
  const segments = rel.split(sep);
  let current = realOutDir;
  for (let i = 0; i < segments.length - 1; i++) {
    const segment = segments[i];
    if (!segment || segment === "." || segment === "..") {
      throw new Error(`Path traversal detected: invalid segment in "${rel}"`);
    }
    current = resolve(current, segment);
    assertInsideOutDir(realOutDir, current);
    const stat = safeLstat(current);
    if (stat?.isSymbolicLink()) {
      throw new Error(
        `Path traversal detected: refusing to write through symlink "${current}" inside "${realOutDir}"`,
      );
    }
    if (stat && !stat.isDirectory()) {
      throw new Error(`Expected directory at "${current}" inside "${realOutDir}"`);
    }
    if (!stat) {
      mkdirSync(current);
    }
    assertInsideOutDir(realOutDir, realpathSync(current));
  }

  const targetStat = safeLstat(absPath);
  if (targetStat?.isSymbolicLink()) {
    throw new Error(
      `Path traversal detected: refusing to write through symlink "${absPath}" inside "${realOutDir}"`,
    );
  }
}

async function fetchRemotePackage(options: PullOptions): Promise<SmappPackage> {
  if (!options.url || !options.token) {
    throw new Error(
      `Source "${options.source}" is not a local file. Pass --url <server> and --token <key> to pull from a live server.`,
    );
  }
  const fetchImpl = options.fetchFn ?? fetch;
  const endpoint = `${normalizeServerUrl(options.url)}/meta/apps/${encodeURIComponent(options.source)}/export`;
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${options.token}`,
    },
    body: JSON.stringify({ includePermissions: true }),
  });
  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Export request failed (${response.status}): ${errText}`);
  }
  const payload = ExportPackageResponseSchema.parse(await response.json());
  return payload.package;
}

export async function runPull(options: PullOptions): Promise<PullResult> {
  let pkg: SmappPackage;
  const localPath = resolve(options.source);
  if (existsSync(localPath)) {
    const raw = JSON.parse(readFileSync(localPath, "utf8")) as unknown;
    pkg = SmappPackageSchema.parse(raw);
  } else {
    pkg = await fetchRemotePackage(options);
  }

  const outDir = resolve(options.outDir ?? pkg.manifest.apiName);
  const outDirStat = safeLstat(outDir);
  if (outDirStat?.isSymbolicLink()) {
    throw new Error(`Path traversal detected: output directory "${outDir}" must not be a symlink`);
  }

  const files = decompileSmappToTs(pkg);
  const filesWritten: string[] = [];

  mkdirSync(outDir, { recursive: true });
  const realOutDir = realpathSync(outDir);
  for (const [relPath, content] of Object.entries(files)) {
    const absPath = resolve(realOutDir, relPath);
    assertNoSymlinkEscape(realOutDir, absPath);
    writeFileSync(absPath, content, "utf8");
    filesWritten.push(relPath);
  }

  return {
    outDir: realOutDir,
    filesWritten: filesWritten.sort(),
    pkg,
  };
}
