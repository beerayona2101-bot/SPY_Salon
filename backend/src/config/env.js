const PLACEHOLDER_PATTERNS = [
  'changeme',
  'placeholder',
  'your_',
  'example',
  'replace_me',
  'default_secret'
];

const isPlaceholder = (val) => {
  const lower = String(val || '').trim().toLowerCase();
  return !lower || PLACEHOLDER_PATTERNS.some((p) => lower.includes(p));
};

const validateEnv = (env = process.env) => {
  const required = ['MONGO_URI', 'JWT_SECRET', 'JWT_REFRESH_SECRET', 'CORS_ORIGIN'];
  const missing = required.filter((k) => !env[k] || String(env[k]).trim() === '');
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  for (const key of ['MONGO_URI', 'JWT_SECRET', 'JWT_REFRESH_SECRET']) {
    if (isPlaceholder(env[key])) {
      throw new Error(`Environment variable ${key} contains a placeholder or empty value.`);
    }
  }

  if (env.JWT_SECRET === env.JWT_REFRESH_SECRET) {
    throw new Error('JWT_SECRET and JWT_REFRESH_SECRET must be distinct.');
  }

  if (Buffer.byteLength(env.JWT_SECRET, 'utf8') < 64) {
    throw new Error('JWT_SECRET must be at least 64 bytes.');
  }

  if (Buffer.byteLength(env.JWT_REFRESH_SECRET, 'utf8') < 64) {
    throw new Error('JWT_REFRESH_SECRET must be at least 64 bytes.');
  }

  return true;
};

module.exports = { validateEnv };
