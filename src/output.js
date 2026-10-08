export function printOk(payload, text) {
  if (text) {
    process.stdout.write(`${text.trim()}\n`);
    return;
  }
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
}

export function printError(payload) {
  process.stderr.write(`${JSON.stringify(payload, null, 2)}\n`);
}
