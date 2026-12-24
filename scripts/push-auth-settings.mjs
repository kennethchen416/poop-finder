// Fallback for `supabase config push` when the access token can't read the whole project
// (the CLI also asks for add-ons, which a narrowly scoped token may not have).
// Pushes only the login settings this app relies on, read from supabase/config.jsonc:
//   auth.site_url, auth.additional_redirect_urls, auth.minimum_password_length
// Needs SUPABASE_ACCESS_TOKEN (Auth config: read and write) and PROJECT_REF.
import { readFileSync } from 'node:fs';

const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = process.env.PROJECT_REF;
if (!token || !ref) {
  console.error('Set SUPABASE_ACCESS_TOKEN and PROJECT_REF.');
  process.exit(1);
}

/** Remove // and /* comments outside strings, and trailing commas, so JSON.parse can read JSONC. */
export function stripJsonc(text) {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      out += c;
      if (c === '\\') out += text[++i] ?? '';
      else if (c === '"') inString = false;
    } else if (c === '"') {
      inString = true;
      out += c;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (c === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i++;
    } else {
      out += c;
    }
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

const config = JSON.parse(stripJsonc(readFileSync(new URL('../supabase/config.jsonc', import.meta.url), 'utf8')));
const auth = config.auth ?? {};
const body = {
  site_url: auth.site_url,
  uri_allow_list: (auth.additional_redirect_urls ?? []).join(','),
  password_min_length: auth.minimum_password_length,
};
console.log('Updating login settings:', JSON.stringify(body, null, 2));

const url = `https://api.supabase.com/v1/projects/${ref}/config/auth`;
const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
const res = await fetch(url, { method: 'PATCH', headers, body: JSON.stringify(body) });
if (!res.ok) {
  console.error(`Update failed: HTTP ${res.status} ${await res.text()}`);
  process.exit(1);
}
const after = await (await fetch(url, { headers })).json();
const ok =
  after.site_url === body.site_url &&
  after.uri_allow_list === body.uri_allow_list &&
  Number(after.password_min_length) === body.password_min_length;
console.log(ok ? 'Login settings now match supabase/config.jsonc.' : `Settings read back differently: ${JSON.stringify({
  site_url: after.site_url, uri_allow_list: after.uri_allow_list, password_min_length: after.password_min_length,
})}`);
process.exit(ok ? 0 : 1);
