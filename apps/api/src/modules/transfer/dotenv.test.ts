import { parseEnv } from 'node:util';
import { expect, test } from 'vitest';
import { formatDotenv, parseDotenv } from './dotenv.ts';

const values = (content: string) => Object.fromEntries(parseDotenv(content).entries.map((e) => [e.name, e.value]));

const file = (count: number) => Array.from({ length: count }, (_, i) => `V${i}=x`).join('\n');

test('T-IMP-01: todos los elementos del formato', () => {
  const content = [
    '\uFEFF# comentario', '', 'PLAIN=valor', 'SPACES =  con espacios  ', 'COMMENT=valor # nota', 'HASH=a#b', 'EMPTY=', 'ONLY_COMMENT= # nota',
    'export EXPORTED=si', "SINGLE='a \"b\" \\n # c'", 'DOUBLE="uno\\ndos" # nota', 'BACK=`it\'s "x"`', 'MULTI="uno', '  dos', '', 'tres "', '  INDENT="  x  "',
    'URL=postgres://u:p@h/db?a=b', 'REF=${OTRA}', 'LAST=fin',
  ].join('\r\n');
  const parsed = parseDotenv(content);
  expect(parsed.errors).toEqual([]);
  expect(parsed.references).toEqual([19]);
  expect(values(content)).toEqual({
    PLAIN: 'valor', SPACES: 'con espacios', COMMENT: 'valor', HASH: 'a#b', EMPTY: '', ONLY_COMMENT: '', EXPORTED: 'si',
    SINGLE: 'a "b" \\n # c', DOUBLE: 'uno\ndos', BACK: 'it\'s "x"', MULTI: 'uno\n  dos\n\ntres ', INDENT: '  x  ',
    URL: 'postgres://u:p@h/db?a=b', REF: '${OTRA}', LAST: 'fin',
  });
});

test('T-IMP-02: los errores indican la línea y nada de su contenido', () => {
  const content = ['A=1', 'marcador', '1B=marcador', 'A=marcador', 'C="marcador" extra', `D=${'ñ'.repeat(20_000)}`, 'E="marcador', 'F=2'].join('\n');
  const { errors, entries } = parseDotenv(content);
  expect(errors).toEqual([
    { line: 2, code: 'MISSING_EQUALS' }, { line: 3, code: 'INVALID_NAME' }, { line: 4, code: 'DUPLICATE', firstLine: 1 },
    { line: 5, code: 'TEXT_AFTER_QUOTE' }, { line: 6, code: 'INVALID_VALUE' }, { line: 7, code: 'UNCLOSED_QUOTE' },
  ]);
  expect(entries.map((e) => e.name)).toEqual(['A', 'F']);
});

test('T-IMP-04: más de 500 variables es un error', () => {
  expect(parseDotenv(file(500)).errors).toEqual([]);
  expect(parseDotenv(file(501)).errors).toEqual([{ line: 501, code: 'TOO_MANY' }]);
});

test('un archivo enorme sin cerrar comillas se lee rápido', () => {
  const start = performance.now();
  parseDotenv(`A="${'\n'.repeat(256 * 1024)}`);
  expect(performance.now() - start).toBeLessThan(1000);
});

test('T-EXP-01: lo exportado se lee igual aquí y con util.parseEnv', () => {
  const samples = [
    '', 'simple', 'a b', ' con bordes ', 'a#b', 'a #b', '#x', "it's", 'di "hola"', `'"`, 'uno\ndos', '\n', "'\n\"", String.raw`a\nb`, String.raw`'a\nb`,
    '${VAR}', '$VAR', 'a=b', '=', 'ñandú 🔑', '\t', '-----BEGIN KEY-----\nabc==\n-----END KEY-----\n', '{"a": "b"}', String.raw`C:\temp`, '\\', '!*&|;<>()', '\u00a0x\u00a0', '\u2028',
  ];
  for (const value of samples) {
    const line = formatDotenv('A', value);
    const content = `ANTES=1\n${line}\nDESPUES=2\n`;
    const expected = { ANTES: '1', A: value, DESPUES: '2' };
    expect([value, values(content)]).toEqual([value, expected]);
    expect([value, { ...parseEnv(content) }]).toEqual([value, expected]);
  }
});

test('T-EXP-02: un valor que el formato no conserva no se exporta', () => {
  for (const value of ['a\rb', 'a\r\nb', '\'"`', String.raw`'\n` + '`']) expect(formatDotenv('A', value)).toBeNull();
});
