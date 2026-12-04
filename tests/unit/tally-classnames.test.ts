/**
 * Guard against glued class names in the Tally UI.
 *
 * The repo's Prettier config runs prettier-plugin-tailwindcss, which trims the spaces at the
 * ends of string literals nested in className={`…`} expressions (lint-staged runs it on every
 * commit). So `t-row${on ? ' is-on' : ''}` silently becomes `t-row${on ? 'is-on' : ''}` →
 * class "t-rowis-on", and every highlight / active row / modifier class stops working.
 * The space must live in the template text instead: `t-row ${on ? 'is-on' : ''}`.
 *
 * This test fails on any className template where a ${…} that yields class names (a string,
 * a ?: / && / || of strings, a nested template) touches a word or another ${…} directly.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOTS = ['components/tally', 'app/[locale]/(tally)'];

function files(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, out);
    else if (e.name.endsWith('.tsx')) out.push(p);
  }
  return out;
}

/** Does this ${…} yield whole class names? */
function producesTokens(node: ts.Node): boolean {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    return node.text.trim().length > 0;
  if (ts.isTemplateExpression(node)) return true;
  if (ts.isParenthesizedExpression(node)) return producesTokens(node.expression);
  if (ts.isConditionalExpression(node))
    return producesTokens(node.whenTrue) || producesTokens(node.whenFalse);
  if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind;
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) return producesTokens(node.right);
    if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken)
      return producesTokens(node.left) || producesTokens(node.right);
  }
  return false;
}

function gluedClassNames(file: string): string[] {
  const text = fs.readFileSync(file, 'utf8');
  if (!text.includes('className')) return [];
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const where = (pos: number) =>
    `${file.replace(/\\/g, '/')}:${sf.getLineAndCharacterOfPosition(pos).line + 1}`;

  const checkTemplate = (tpl: ts.TemplateExpression) => {
    tpl.templateSpans.forEach((span, i) => {
      const before = i === 0 ? tpl.head.text : tpl.templateSpans[i - 1]!.literal.text;
      const mine = producesTokens(span.expression);
      const prevMine = i > 0 && producesTokens(tpl.templateSpans[i - 1]!.expression);
      if ((/[A-Za-z0-9_]$/.test(before) && mine) || (before === '' && i > 0 && (mine || prevMine)))
        found.push(
          `${where(span.expression.getStart(sf))}  …${before.slice(-20)}\${${span.expression.getText(sf).slice(0, 40)}…`,
        );
      if (/^[A-Za-z0-9_]/.test(span.literal.text) && mine)
        found.push(`${where(span.literal.getStart(sf))}  …}${span.literal.text.slice(0, 20)}`);
    });
  };

  const visit = (n: ts.Node) => {
    if (ts.isJsxAttribute(n) && n.name.getText(sf) === 'className' && n.initializer) {
      const scan = (m: ts.Node) => {
        if (ts.isTemplateExpression(m)) checkTemplate(m);
        if (ts.isArrowFunction(m) || ts.isFunctionExpression(m)) return;
        ts.forEachChild(m, scan);
      };
      scan(n.initializer);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

describe('tally className templates', () => {
  it('separate class names with a space in the template text, not inside a nested string', () => {
    const all = ROOTS.flatMap((r) => files(r));
    expect(all.length).toBeGreaterThan(50);
    expect(all.flatMap(gluedClassNames)).toEqual([]);
  });

  it('the check catches the fragile pattern', () => {
    const tmp = path.join(
      fs.mkdtempSync(path.join(process.env.TEMP ?? process.env.TMPDIR ?? '.', 'tcls-')),
      'x.tsx',
    );
    fs.writeFileSync(
      tmp,
      "export const A = ({ on }: { on: boolean }) => <div className={`t-row${on ? ' is-on' : ''}`} />;\n" +
        "export const B = ({ on }: { on: boolean }) => <div className={`t-row ${on ? 'is-on' : ''} t-x-${on}`} />;\n",
    );
    try {
      const found = gluedClassNames(tmp);
      expect(found).toHaveLength(1);
      expect(found[0]).toContain(':1');
    } finally {
      fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
    }
  });
});
