/**
 * Small JSON Schema (draft-04) checker for the official ITR schemas: type, required, properties,
 * additionalProperties, enum, pattern, length, minimum/maximum, items, minItems/maxItems, allOf/anyOf/oneOf, $ref.
 * Returns readable error paths. Used in tests and to check an export before download.
 */
type Schema = Record<string, unknown>;

export function validateSchema(
  root: Schema,
  data: unknown,
  max = 50,
): string[] {
  const errors: string[] = [];
  const defs = (root.definitions ?? {}) as Record<string, Schema>;
  const resolve = (s: Schema): Schema => {
    let cur = s;
    for (let i = 0; i < 20 && typeof cur.$ref === "string"; i++)
      cur = defs[(cur.$ref as string).split("/").pop()!] ?? {};
    return cur;
  };
  const typeOk = (t: string, v: unknown) =>
    t === "integer"
      ? Number.isInteger(v)
      : t === "number"
        ? typeof v === "number" && Number.isFinite(v)
        : t === "array"
          ? Array.isArray(v)
          : t === "object"
            ? !!v && typeof v === "object" && !Array.isArray(v)
            : t === "null"
              ? v === null
              : typeof v === t;

  const check = (s0: Schema, v: unknown, path: string): boolean => {
    if (errors.length >= max) return false;
    const s = resolve(s0);
    const before = errors.length;
    const fail = (m: string) =>
      errors.length < max && errors.push(`${path || "/"}: ${m}`);
    if (s.type) {
      const ts = Array.isArray(s.type)
        ? (s.type as string[])
        : [s.type as string];
      if (!ts.some((t) => typeOk(t, v))) {
        fail(`should be ${ts.join("|")}`);
        return false;
      }
    }
    if (Array.isArray(s.enum) && !s.enum.some((e) => e === v))
      fail(
        `should be one of ${(s.enum as unknown[]).slice(0, 8).join(", ")}${(s.enum as unknown[]).length > 8 ? "…" : ""}`,
      );
    if (typeof v === "string") {
      if (
        typeof s.pattern === "string" &&
        !new RegExp(`^(?:${s.pattern})$`).test(v) &&
        !new RegExp(s.pattern).test(v)
      )
        fail(`does not match ${s.pattern}`);
      if (typeof s.maxLength === "number" && v.length > s.maxLength)
        fail(`longer than ${s.maxLength}`);
      if (typeof s.minLength === "number" && v.length < s.minLength)
        fail(`shorter than ${s.minLength}`);
    }
    if (typeof v === "number") {
      if (typeof s.minimum === "number" && v < s.minimum)
        fail(`below ${s.minimum}`);
      if (typeof s.maximum === "number" && v > s.maximum)
        fail(`above ${s.maximum}`);
      if (
        typeof s.pattern === "string" &&
        !new RegExp(s.pattern).test(String(v))
      )
        fail(`does not match ${s.pattern}`);
    }
    if (Array.isArray(v)) {
      if (typeof s.minItems === "number" && v.length < s.minItems)
        fail(`needs at least ${s.minItems} items`);
      if (typeof s.maxItems === "number" && v.length > s.maxItems)
        fail(`at most ${s.maxItems} items`);
      if (s.items && typeof s.items === "object")
        v.forEach((x, i) => check(s.items as Schema, x, `${path}/${i}`));
    }
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const o = v as Record<string, unknown>;
      const props = (s.properties ?? {}) as Record<string, Schema>;
      for (const k of (s.required as string[] | undefined) ?? [])
        if (!(k in o)) fail(`missing ${k}`);
      for (const [k, x] of Object.entries(o)) {
        if (props[k]) check(props[k], x, `${path}/${k}`);
        else if (s.additionalProperties === false) fail(`unknown field ${k}`);
      }
    }
    for (const sub of (s.allOf as Schema[] | undefined) ?? [])
      check(sub, v, path);
    const tryAll = (subs: Schema[]) =>
      subs.filter((sub) => {
        const keep = errors.length;
        const ok = check(sub, v, path) && errors.length === keep;
        errors.length = keep;
        return ok;
      }).length;
    if (Array.isArray(s.anyOf) && tryAll(s.anyOf as Schema[]) === 0)
      fail("matches none of the allowed shapes");
    if (Array.isArray(s.oneOf) && tryAll(s.oneOf as Schema[]) !== 1)
      fail("should match exactly one allowed shape");
    return errors.length === before;
  };
  check(root, data, "");
  return errors;
}
