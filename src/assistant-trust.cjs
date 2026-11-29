'use strict';
// Model trust policy: checks BOTH the verified provider (and official origin when supplied) AND the model ID.
//   - 'nabra':      'local-trained'
//   - 'openai':     official OpenAI models only (gpt-4+, o1..o9; excluding gpt-oss)
//   - 'gemini':     official Google Gemini models only (gemini-4+, gemini-3.5+ flash*)
//   - 'anthropic':  official Anthropic Claude models only (claude-5+, fable, opus 4+, haiku 4.5+, sonnet 3.5+)
//   - 'openrouter': ONLY models with an explicit official vendor prefix (openai/, google/, anthropic/)
//                   matching the rules above.
//   - 'custom' (OpenAI-compatible), 'local-custom', local engines, 'groq', 'deepseek', and any unknown
//     provider or spoofed endpoint origin: ALWAYS 'restricted', regardless of the model name.
const OFFICIAL_ORIGINS = {
  openai: 'https://api.openai.com',
  gemini: 'https://generativelanguage.googleapis.com',
  anthropic: 'https://api.anthropic.com',
  openrouter: 'https://openrouter.ai',
};

const ver = (major, minor) => Number(major) + (minor ? Number('0.' + minor) : 0);

function isTrustedGoogle(id) {
  const m = id.match(/^gemini-(\d+)(?:[.-](\d+))?-(flash(?:-lite)?|pro|ultra|nano)?/);
  if (!m) return false;
  const v = ver(m[1], m[2]);
  return v >= 4 || (v >= 3.5 && /^flash/.test(m[3] || ''));
}

function isTrustedOpenAI(id) {
  if (/^gpt-oss/.test(id)) return false;
  const m = id.match(/^(?:chat)?gpt-(\d+)(?:\.(\d+))?/);
  if (m) return ver(m[1], m[2]) >= 4;
  return /^o[1-9](?:-|$)/.test(id);
}

function isTrustedAnthropic(id) {
  if (!/^claude/.test(id)) return false;
  if (/^claude-fable/.test(id)) return true;
  const fam = (id.match(/(opus|sonnet|haiku)/) || [])[1];
  let v = null;
  let m = id.match(/^claude-(\d+)(?:[.-](\d))?(?:-|$)/);
  if (m) v = ver(m[1], m[2]);
  m = id.match(/^claude-(?:opus|sonnet|haiku)-(\d+)(?:-(\d))?(?:-|$)/);
  if (m) v = ver(m[1], m[2]);
  if (v === null) return false;
  if (v >= 5) return true;
  if (fam === 'haiku') return v >= 4.5;
  if (fam === 'opus') return v >= 4;
  return v >= 3.5;
}

function matchesOfficialOrigin(pid, endpoint) {
  if (!endpoint) return true;
  try {
    return new URL(String(endpoint)).origin === OFFICIAL_ORIGINS[pid];
  } catch {
    return false;
  }
}

function trustOf(providerId, model, endpoint) {
  const pid = String(providerId || '').trim().toLowerCase();
  if (pid === 'nabra') return 'local-trained';
  if (!Object.prototype.hasOwnProperty.call(OFFICIAL_ORIGINS, pid)) return 'restricted';
  if (!matchesOfficialOrigin(pid, endpoint)) return 'restricted';

  const raw = String(model || '').trim().toLowerCase();
  if (!raw) return 'restricted';

  if (pid === 'openai') {
    if (raw.includes('/')) return 'restricted';
    return isTrustedOpenAI(raw.replace(/[_\s]+/g, '-')) ? 'trusted' : 'restricted';
  }
  if (pid === 'gemini') {
    const clean = raw.replace(/^models\//, '');
    if (clean.includes('/')) return 'restricted';
    return isTrustedGoogle(clean.replace(/[_\s]+/g, '-')) ? 'trusted' : 'restricted';
  }
  if (pid === 'anthropic') {
    if (raw.includes('/')) return 'restricted';
    return isTrustedAnthropic(raw.replace(/[_\s]+/g, '-')) ? 'trusted' : 'restricted';
  }
  if (pid === 'openrouter') {
    const parts = raw.split('/');
    if (parts.length !== 2) return 'restricted';
    const vendor = parts[0];
    const id = parts[1].split(':')[0].replace(/[_\s]+/g, '-');
    if (vendor === 'openai') return isTrustedOpenAI(id) ? 'trusted' : 'restricted';
    if (vendor === 'google') return isTrustedGoogle(id) ? 'trusted' : 'restricted';
    if (vendor === 'anthropic') return isTrustedAnthropic(id) ? 'trusted' : 'restricted';
    return 'restricted';
  }

  return 'restricted';
}

module.exports = { trustOf };
