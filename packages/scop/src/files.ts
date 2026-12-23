/**
 * Standing in for a directory of SCOP files.
 *
 * `Bio.SCOP` can be pointed at the directory the parsable files were unpacked into and left to work
 * out each file's name from the release version. Nothing here touches a file system, so a directory is
 * given as a plain object from path to text; the names are still built the way Biopython builds them,
 * which is the part worth getting right.
 */

/** A directory: the text of each file in it, keyed by the path it would have on disk. */
export type DirectoryFiles = Readonly<Record<string, string>>;

/** Python's `FileNotFoundError`, raised for a path the given directory does not hold. */
export class FileNotFoundError extends Error {
  /** @param path - The path that was asked for. */
  constructor(path: string) {
    super(`[Errno 2] No such file or directory: '${path}'`);
    this.name = "FileNotFoundError";
  }
}

/**
 * Join path components the way `os.path.join` does on Unix.
 *
 * @param first - The first component. @param rest - The others; one that starts with `/` throws away
 * everything before it.
 * @returns The joined path.
 * @example
 * ```ts
 * joinPath("/data/scop", "dir.cla.scop.txt_1.75");   // "/data/scop/dir.cla.scop.txt_1.75"
 * joinPath("/data", "/etc");                          // "/etc"
 * ```
 */
export function joinPath(first: string, ...rest: string[]): string {
  let path = first;
  for (const b of rest) {
    if (b.startsWith("/")) path = b;
    else if (path === "" || path.endsWith("/")) path += b;
    else path += `/${b}`;
  }
  return path;
}

/**
 * Read a file out of a directory.
 *
 * @param files - The directory. @param path - The path to read.
 * @returns The file's text.
 * @throws {@link FileNotFoundError} if the directory does not hold it, with Python's own message.
 */
export function openFile(files: DirectoryFiles, path: string): string {
  if (!Object.hasOwn(files, path)) throw new FileNotFoundError(path);
  return files[path]!;
}

/**
 * The name of a SCOP parsable file, as Biopython's `_open_scop_file` builds it.
 *
 * @param dirPath - The directory the files are in. @param version - The SCOP release, e.g. `"1.75"`.
 * @param filetype - `cla`, `des` or `hie`.
 * @returns The full path, e.g. `"/data/scop/dir.cla.scop.txt_1.75"`.
 */
export function scopFilePath(dirPath: string, version: string, filetype: string): string {
  return joinPath(dirPath, `dir.${filetype}.scop.txt_${version}`);
}
