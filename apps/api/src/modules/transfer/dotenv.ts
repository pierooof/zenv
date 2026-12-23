import { type ImportErrorCode, LIMITS, variableName, variableValue } from '@zenv/shared';

export type Entry = { name: string; value: string; line: number };
type Problem = { line: number; code: ImportErrorCode; firstLine?: number };
export type Parsed = { entries: Entry[]; errors: Problem[]; references: number[] };

/**
 * Lector estricto: `util.parseEnv` ignora en silencio las líneas erróneas y los duplicados.
 * Los errores llevan solo el número de línea, porque la línea puede contener un secreto.
 */
export function parseDotenv(content: string): Parsed {
  const lines = content.replace(/^\uFEFF/, '').replaceAll(/\r\n?/g, '\n').split('\n');
  const result: Parsed = { entries: [], errors: [], references: [] };
  const firstLines = new Map<string, number>();

  for (let i = 0; i < lines.length; i++) {
    const line = i + 1;
    const text = lines[i]!.trim();
    if (!text || text.startsWith('#')) continue;
    const fail = (code: ImportErrorCode) => result.errors.push({ line, code });

    const equals = text.indexOf('=');
    if (equals < 0) {
      fail('MISSING_EQUALS');
      continue;
    }
    const name = text.slice(0, equals).replace(/^export\s+/, '').trim();
    let value = text.slice(equals + 1).trimStart();
    const quote = /^['"`]/.exec(value)?.[0];
    if (quote) {
      // Un valor entre comillas conserva sus espacios y puede ocupar varias líneas.
      const parts: string[] = [];
      let rest = lines[i]!.trimStart().slice(equals + 1).trimStart().slice(1);
      let last = i;
      while (!rest.includes(quote) && last + 1 < lines.length) {
        parts.push(rest);
        rest = lines[++last]!;
      }
      const end = rest.indexOf(quote);
      if (end < 0) {
        fail('UNCLOSED_QUOTE');
        continue;
      }
      i = last;
      if (!/^\s*(#.*)?$/.test(rest.slice(end + 1))) {
        fail('TEXT_AFTER_QUOTE');
        continue;
      }
      value = [...parts, rest.slice(0, end)].join('\n');
      if (quote === '"') value = value.replaceAll(String.raw`\n`, '\n');
    } else {
      value = value.replace(/(^|\s)#.*$/, '').trimEnd();
    }

    if (!variableName.safeParse(name).success) {
      fail('INVALID_NAME');
      continue;
    }
    if (!variableValue.safeParse(value).success) {
      fail('INVALID_VALUE');
      continue;
    }
    const firstLine = firstLines.get(name);
    if (firstLine !== undefined) {
      result.errors.push({ line, code: 'DUPLICATE', firstLine });
      continue;
    }
    firstLines.set(name, line);
    if (value.includes('${')) result.references.push(line);
    result.entries.push({ name, value, line });
    if (result.entries.length > LIMITS.variablesPerEnvironment) {
      fail('TOO_MANY');
      break;
    }
  }
  return result;
}

/** Línea para un archivo `.env`, o nulo si el formato no puede conservar el valor exacto. */
export function formatDotenv(name: string, value: string): string | null {
  if (value.includes('\r')) return null;
  if (/^[\w./:@%+,-]*$/.test(value)) return `${name}=${value}`;
  if (!value.includes("'")) return `${name}='${value}'`;
  // Entre comillas dobles, la secuencia \n se leería como un salto de línea.
  if (!value.includes('"') && !value.includes(String.raw`\n`)) return `${name}="${value}"`;
  if (!value.includes('`')) return `${name}=\`${value}\``;
  return null;
}
