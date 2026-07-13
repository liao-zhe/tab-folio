const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f]/u;

export function hasControlCharacters(value: string): boolean {
  return CONTROL_CHARACTERS.test(value);
}

export function isEnvelopeIdentifier(value: string): boolean {
  return value.length > 0 && !hasControlCharacters(value);
}

export function isRecord(input: unknown): input is Record<string, unknown> {
  if (input === null || typeof input !== "object" || Array.isArray(input)) return false;
  const prototype = Object.getPrototypeOf(input);
  return prototype === Object.prototype || prototype === null;
}

export function hasExactKeys<TKeys extends string>(
  input: unknown,
  keys: readonly TKeys[]
): input is Record<TKeys, unknown> {
  if (!isRecord(input)) return false;
  const actual = Object.keys(input).sort();
  const expected = [...keys].sort();
  return actual.length === expected.length
    && actual.every((key, index) => key === expected[index]);
}

export function hasRequiredAndOnlyKeys<TRequired extends string, TOptional extends string>(
  input: unknown,
  required: readonly TRequired[],
  optional: readonly TOptional[]
): input is Record<TRequired, unknown> & Partial<Record<TOptional, unknown>> {
  if (!isRecord(input)) return false;
  const allowed: readonly string[] = [...required, ...optional];
  return required.every((key) => Object.prototype.hasOwnProperty.call(input, key))
    && Object.keys(input).every((key) => allowed.includes(key));
}
