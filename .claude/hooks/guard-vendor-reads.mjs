// PreToolUse hook (Bash / PowerShell): ask the user before a shell command reads
// vendor or generated files (node_modules, .next, build output, lockfile ...).
// Commands that only EXCLUDE those paths (grep --exclude-dir, find -prune, rg -g '!x')
// pass through. Read / Grep / Glob are covered by the "ask" rules in settings.json.
let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', () => {
  let cmd = '';
  try {
    cmd = String(JSON.parse(raw)?.tool_input?.command ?? '');
  } catch {
    return; // not our payload: allow
  }
  const vendor =
    /(^|[\s'"=:(/\\])(node_modules|\.next|\.lighthouseci|playwright-report|coverage)([/\\\s'")]|$)|package-lock\.json|\.tsbuildinfo|harness[/\\]dist/i;
  if (!vendor.test(cmd)) return;
  const onlyExcludes =
    /--exclude(-dir)?[= ]['"]?[^\s]*(node_modules|\.next)|-prune|!['"]?[^\s]*node_modules|-not\s+-path|--ignore[= ]['"]?[^\s]*node_modules/i;
  if (onlyExcludes.test(cmd)) return;
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'ask',
        permissionDecisionReason:
          "Project rule (AGENTS.md): reading node_modules / build output / lockfiles needs the owner's OK.",
      },
    }),
  );
});
