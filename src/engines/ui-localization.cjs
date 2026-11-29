const fs = require('node:fs');
const path = require('node:path');
// Local catalog lookup for native Electron labels and notifications.
exports.create = (folder, getLanguage) => {
  const cache = new Map();
  return value => {
    if (typeof value !== 'string') return value;
    const language = getLanguage();
    if (language === 'ar') return value;
    if (!cache.has(language)) {
      const source = JSON.parse(fs.readFileSync(path.join(folder, 'ar.json'), 'utf8'));
      const target = JSON.parse(fs.readFileSync(path.join(folder, language + '.json'), 'utf8'));
      const exact = new Map(), patterns = [];
      for (const [key, text] of Object.entries(source)) {
        if (typeof target[key] !== 'string') continue;
        const normalized = text.trim().replace(/\s+/gu, ' ');
        const names = [...normalized.matchAll(/\{(\w+)\}/g)].map(m => m[1]);
        if (!names.length) { if (!exact.has(normalized)) exact.set(normalized, target[key]); continue; }
        const tokens = normalized.split(/\{(\w+)\}/);
        if (!tokens.filter((_,i)=>!(i%2)).join('').trim()) continue;
        const regex = tokens.map((part, i) => i % 2 ? '(.+?)' : part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('');
        patterns.push({ pattern: new RegExp('^' + regex + '$', 'u'), names, text: target[key], weight: tokens.filter((_,i)=>!(i%2)).join('').length });
      }
      patterns.sort((a,b)=>b.weight-a.weight);
      cache.set(language, { exact, patterns });
    }
    const {exact, patterns} = cache.get(language);
    const normalized = value.trim().replace(/\s+/gu, ' ');
    let translated = exact.get(normalized);
    if (translated === undefined) for (const entry of patterns) {
      const match = entry.pattern.exec(normalized);
      if (!match) continue;
      const values = Object.fromEntries(entry.names.map((name,i)=>[name,match[i+1]]));
      translated = entry.text.replace(/\{(\w+)\}/g,(token,name)=>(values[name] === undefined ? token : exact.get(values[name].trim()) ?? values[name]));
      break;
    }
    if (translated === undefined) return value;
    return (value.match(/^\s*/u)?.[0] || '') + translated.trim() + (value.match(/\s*$/u)?.[0] || '');
  };
};
