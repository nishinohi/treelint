/** A problem in a treelint.jsonc file. The message is complete and ready to print. */
export class ConfigError extends Error {}

/** A command was used in a way that cannot work, e.g. a path that does not exist. */
export class UsageError extends Error {}
