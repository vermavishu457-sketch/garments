/**
 * Sign-out clean-up for the accounts books (/admin/tally).
 *
 * In cloud mode the browser keeps a full copy of the books in IndexedDB
 * (`tally-books:<user id>`, see lib/tally/store/idb.ts). Signing out must not leave
 * that copy readable on a shared computer, so POST /auth/signout answers a signed-in
 * user with this small page: it deletes that user's copy, then goes on to `home`.
 *
 *  · Rows not yet saved to the cloud are never dropped silently: the page asks first
 *    (Cancel keeps the copy; signing in again and pressing Save uploads them).
 *  · Another open tab of the books closes its connection when asked (idb.ts), so the
 *    delete is not held up; the page still moves on after a few seconds whatever happens.
 *  · Without JavaScript it simply continues to `home` (meta refresh + link).
 *  · Local-mode books (`tally-books:local…`) are the only copy of those books and are kept.
 */
import { CHUNK_PREFIX, dbName } from './store/idb';

/** `<`, the JS line separators U+2028 / U+2029 and U+FFFF (built without literal escapes). */
const UNSAFE_IN_SCRIPT = new RegExp(`[<${String.fromCharCode(0x2028, 0x2029, 0xffff)}]`, 'g');

/** JSON for inline <script>: no `</script>` / `<!--` can break out of the tag. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(
    UNSAFE_IN_SCRIPT,
    (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'),
  );
}

function escapeAttr(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

/** The inline script (exported for tests). */
export function forgetBooksScript(userId: string, home: string): string {
  return `(function () {
  var name = ${scriptJson(dbName(userId))}, home = ${scriptJson(home)}, chunk = ${scriptJson(CHUNK_PREFIX)}, done = false;
  function go() { if (done) return; done = true; location.replace(home); }
  function remove() {
    var del = indexedDB.deleteDatabase(name);
    del.onsuccess = del.onerror = go;
    del.onblocked = function () { setTimeout(go, 3000); };
  }
  function unsavedCount(db, cb) {
    try {
      var req = db.transaction('records', 'readonly').objectStore('records').getAll();
      req.onsuccess = function () {
        var dirty = {}, vals = req.result || [], i, j, rows, n = 0, k;
        function isChunk(v) { return v && typeof v.id === 'string' && v.id.indexOf(chunk) === 0; }
        try {
          for (i = 0; i < vals.length; i++) if (isChunk(vals[i])) {
            rows = JSON.parse(vals[i].json);
            for (j = 0; j < rows.length; j++) dirty[rows[j].id] = rows[j].dirty;
          }
          for (i = 0; i < vals.length; i++) if (vals[i] && !isChunk(vals[i])) dirty[vals[i].id] = vals[i].dirty;
          for (k in dirty) if (dirty[k]) n++;
        } catch (e) {}
        cb(n);
      };
      req.onerror = function () { cb(0); };
    } catch (e) { cb(0); }
  }
  try {
    if (!window.indexedDB) return go();
    (indexedDB.databases ? indexedDB.databases() : Promise.resolve(null)).then(function (list) {
      if (list && !list.some(function (d) { return d.name === name; })) return go();
      var open = indexedDB.open(name);
      open.onupgradeneeded = function () { open.transaction.abort(); };
      open.onerror = go;
      open.onblocked = go;
      open.onsuccess = function () {
        var db = open.result;
        unsavedCount(db, function (n) {
          db.close();
          if (n > 0 && !confirm(n + ' change(s) in Accounts are not saved to the cloud yet.\\n\\nOK: delete them from this computer and sign out.\\nCancel: keep them here (sign in again and press Save to upload them).')) return go();
          remove();
        });
      };
    }, go);
    setTimeout(go, 15000);
  } catch (e) { go(); }
})();`;
}

/** Full page sent by POST /auth/signout to a user who was signed in. */
export function forgetBooksHtml(userId: string, home: string): string {
  const href = escapeAttr(home);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Signing out…</title>
<noscript><meta http-equiv="refresh" content="0;url=${href}"></noscript></head>
<body style="font:14px system-ui,sans-serif;margin:24px"><p>Signing out… <a href="${href}">Continue</a></p>
<script>${forgetBooksScript(userId, home)}</script></body></html>`;
}

export function forgetBooksResponse(userId: string, home: string): Response {
  return new Response(forgetBooksHtml(userId, home), {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
