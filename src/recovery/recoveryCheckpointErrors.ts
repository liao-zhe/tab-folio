export class RecoveryBeforeEffectCheckpointError extends Error {
  readonly recordId: string;

  constructor(recordId: string, reason: string) {
    super(`Recovery checkpoint before native effect is unavailable: ${reason}`);
    this.name = "RecoveryBeforeEffectCheckpointError";
    this.recordId = recordId;
  }
}

export class RecoveryAfterEffectCheckpointError extends Error {
  readonly recordId: string;

  constructor(recordId: string, reason: string) {
    super(`Recovery checkpoint after native effect is unavailable: ${reason}`);
    this.name = "RecoveryAfterEffectCheckpointError";
    this.recordId = recordId;
  }
}

export function isRecoveryCheckpointBarrierError(
  error: unknown
): error is RecoveryBeforeEffectCheckpointError | RecoveryAfterEffectCheckpointError {
  return error instanceof RecoveryBeforeEffectCheckpointError
    || error instanceof RecoveryAfterEffectCheckpointError;
}
