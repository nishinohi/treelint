import { realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join as joinNative, relative, sep } from "node:path";

/** Path of `to` relative to `from`, with forward slashes. Empty when they are the same. */
export function toPosix(from: string, to: string): string {
  const path = relative(from, to);
  return sep === "/" ? path : path.split(sep).join("/");
}

export function isInside(directory: string, path: string): boolean {
  const rel = toPosix(directory, path);
  return !isAbsolute(rel) && rel !== ".." && !rel.startsWith("../");
}

/** Resolves symbolic links in the part of the path that exists. */
export function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return dirname(path) === path ? path : joinNative(realPath(dirname(path)), basename(path));
  }
}

export const join = (directory: string, name: string) => (directory === "" ? name : `${directory}/${name}`);

export const parent = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));

export const isWithin = (path: string, directory: string) =>
  directory === "" || path === directory || path.startsWith(`${directory}/`);

/** Directories end with a slash everywhere in the output, as in the config. */
export const asDirectory = (path: string) => (path === "" ? "./" : `${path}/`);
