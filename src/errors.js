export class TorchError extends Error {
  constructor(type, message, hint, exitCode = 1) {
    super(message);
    this.type = type;
    this.hint = hint;
    this.exitCode = exitCode;
  }

  toJSON() {
    const error = { type: this.type, message: this.message };
    if (this.hint) error.hint = this.hint;
    return { ok: false, error };
  }
}
