/** Write `message` as a line through `err`, and return the exit code `code`: how a command reports why it stopped. */
export function fail(err, message, code = 1) {
  err(`${message}\n`);
  return code;
}
