const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function createRecitationCache(directory) {
  const validName = /^(?:hafs(?:-husary)?|warsh)-(?:00[1-9]|0[1-9]\d|10\d|11[0-4])\.opus$/;
  const getPaths = name => {
    if (typeof name !== 'string' || !validName.test(name)) throw Error('Unknown recitation cache key');
    return [path.join(directory, name), path.join(directory, name + '.json')];
  };
  async function readMetadata(file) {
    try { return JSON.parse(await fs.readFile(file, 'utf8')); }
    catch { return null; }
  }
  return {
    async list() {
      const files = await fs.readdir(directory).catch(() => []);
      return Promise.all(files.filter(name => validName.test(name)).map(async name => {
        const [audio, metadata] = getPaths(name);
        const headers = await readMetadata(metadata);
        const size = (await fs.stat(audio).catch(() => null))?.size;
        return { name, headers: Number(headers?.['content-length']) === size ? headers : null };
      }));
    },
    async get(name) {
      const [audio, metadata] = getPaths(name);
      const headers = await readMetadata(metadata);
      if (!headers) return null;
      const bytes = await fs.readFile(audio).catch(() => null);
      return bytes ? { bytes: new Uint8Array(bytes), headers } : null;
    },
    async touch(name, used) {
      const [, metadata] = getPaths(name);
      const headers = await readMetadata(metadata);
      if (headers) {
        headers['x-mihrab-used'] = String(used);
        await fs.writeFile(metadata, JSON.stringify(headers));
      }
    },
    async put(name, bytes, headers) {
      const [audio, metadata] = getPaths(name);
      const data = Buffer.from(bytes);
      if (data.length > 100_000_000 || data.toString('ascii', 0, 4) !== 'OggS' ||
          !data.subarray(0, 64).includes('OpusHead')) throw Error('Invalid audio cache entry');
      const tmp = audio + '.' + randomUUID();
      await fs.mkdir(directory, { recursive: true });
      try {
        await fs.writeFile(tmp, data, { flag: 'wx' });
        await fs.rename(tmp, audio);
        await fs.writeFile(metadata, JSON.stringify(headers));
      } finally {
        await fs.rm(tmp, { force: true });
      }
    },
    async delete(name) {
      const files = getPaths(name);
      await Promise.all(files.map(file => fs.rm(file, { force: true })));
      return true;
    },
  };
}

module.exports = { createRecitationCache };
