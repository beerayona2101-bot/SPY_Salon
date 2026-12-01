const crypto = require('crypto');

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

const base32Encode = (buf) => {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
};

const base32Decode = (str) => {
  const clean = String(str || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];
  for (const char of clean) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
};

const getEncryptionKey = () => {
  const material = process.env.TOTP_ENCRYPTION_KEY || process.env.JWT_SECRET || '';
  if (!material) throw new Error('TOTP encryption key material is missing');
  return crypto.createHash('sha256').update(material).digest();
};

const generateTotpSecret = () => base32Encode(crypto.randomBytes(20));

const encryptTotpSecret = (plainSecret) => {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainSecret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
};

const decryptTotpSecret = (encryptedStr) => {
  const [ivHex, tagHex, dataHex] = String(encryptedStr || '').split(':');
  if (!ivHex || !tagHex || !dataHex) throw new Error('Invalid encrypted TOTP secret');
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
  return decrypted.toString('utf8');
};

const generateHotp = (secretBase32, counter) => {
  const key = base32Decode(secretBase32);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1000000).padStart(6, '0');
};

const verifyTotpToken = (secretBase32, token, { window = 1, lastStep = -1 } = {}) => {
  const cleanToken = String(token || '').trim();
  if (!/^\d{6}$/.test(cleanToken)) return { valid: false, reason: 'invalid_format' };

  const currentStep = Math.floor(Date.now() / 30000);
  for (let delta = -window; delta <= window; delta++) {
    const step = currentStep + delta;
    if (step < 0) continue;
    const expected = generateHotp(secretBase32, step);
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(cleanToken, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      if (step <= lastStep) {
        return { valid: false, reason: 'replayed' };
      }
      return { valid: true, step };
    }
  }
  return { valid: false, reason: 'mismatch' };
};

module.exports = {
  generateTotpSecret,
  encryptTotpSecret,
  decryptTotpSecret,
  generateHotp,
  verifyTotpToken
};
