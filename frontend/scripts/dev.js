#!/usr/bin/env node

/**
 * SPY Salon Frontend - Dedicated Development Server Launcher
 * 
 * Automatically detects the active physical network adapter's IPv4 address
 * (prioritizing Wi-Fi and Ethernet while avoiding virtual interfaces),
 * binds Next.js to 0.0.0.0 so it is accessible across the local network,
 * preserves the 4096 MB Node.js memory allocation, and displays both the
 * Localhost URL and the real IPv4 Network URL in the terminal.
 */

const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

// 1. Detect the most appropriate active local IPv4 address
function getNetworkIPv4() {
  const interfaces = os.networkInterfaces();
  const candidates = [];

  const virtualRegex = /(loopback|virtual|vethernet|wsl|hyper-v|vmware|vbox|docker|pseudo|teredo|npcap|tap|tun|bridge)/i;
  const wifiRegex = /(wi-?fi|wireless|wlan)/i;
  const ethRegex = /(ethernet|eth|en|lan)/i;

  for (const [name, netList] of Object.entries(interfaces)) {
    if (!netList) continue;
    for (const net of netList) {
      const isIPv4 = net.family === 'IPv4' || net.family === 4;
      if (!isIPv4 || net.internal) continue;

      const ip = net.address;
      if (!ip || ip.startsWith('127.') || ip.startsWith('169.254.')) continue;
      if (!/^(\d{1,3}\.){3}\d{1,3}$/.test(ip)) continue;

      let score = 0;
      if (wifiRegex.test(name)) score += 20;
      else if (ethRegex.test(name)) score += 15;

      if (virtualRegex.test(name)) score -= 50;

      if (ip.startsWith('192.168.')) score += 10;
      else if (ip.startsWith('10.')) score += 8;
      else if (/^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(ip)) score += 6;

      candidates.push({ name, ip, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates.length > 0 ? candidates[0].ip : null;
}

// 2. Resolve paths, port, and Next.js arguments
const frontendDir = path.resolve(__dirname, '..');
const nextBinPath = path.resolve(frontendDir, 'node_modules/next/dist/bin/next');

const userArgs = process.argv.slice(2);
let port = process.env.PORT || '3000';
let hostSpecified = false;
let portSpecified = false;

for (let i = 0; i < userArgs.length; i++) {
  if (userArgs[i] === '-p' || userArgs[i] === '--port') {
    if (userArgs[i + 1]) {
      port = userArgs[i + 1];
      portSpecified = true;
    }
  } else if (userArgs[i] === '-H' || userArgs[i] === '--hostname') {
    hostSpecified = true;
  }
}

const networkIp = getNetworkIPv4();

// Build CLI arguments
const nextArgs = [
  '--max-old-space-size=4096',
  nextBinPath,
  'dev'
];

if (!hostSpecified) {
  nextArgs.push('-H', '0.0.0.0');
}

if (!portSpecified) {
  nextArgs.push('-p', port);
}

// Append any additional arguments provided by user
nextArgs.push(...userArgs);

// 3. Configure environment
const env = { ...process.env };
// Ensure 4096 MB memory is passed to any spawned child worker threads
if (!env.NODE_OPTIONS || !env.NODE_OPTIONS.includes('--max-old-space-size')) {
  env.NODE_OPTIONS = `${env.NODE_OPTIONS || ''} --max-old-space-size=4096`.trim();
}
// Preserve terminal colors when piping stdout
if (!env.FORCE_COLOR) {
  env.FORCE_COLOR = '1';
}

// Ignore EPIPE errors on process.stdout (e.g. piped to another process that exited)
process.stdout.on('error', (err) => {
  if (err.code === 'EPIPE') {
    process.exit(0);
  }
});

// 4. Launch Next.js dev server
const child = spawn(process.execPath, nextArgs, {
  cwd: frontendDir,
  env,
  stdio: ['inherit', 'pipe', 'inherit']
});

// 5. Intercept and format terminal output
let sawLocal = false;
let sawNetwork = false;
let buffer = '';

function processLine(line) {
  let output = line;

  // Track Local URL output
  if (/- Local:\s+/i.test(line)) {
    sawLocal = true;
  }

  // Intercept and replace 0.0.0.0 or [::] on the Network line with the detected IPv4 address
  if (/- Network:\s+/i.test(line)) {
    sawNetwork = true;
    if (networkIp) {
      output = line.replace(/(- Network:\s+https?:\/\/)(0\.0\.0\.0|\[::\]|127\.0\.0\.1|localhost)/i, (m, prefix) => {
        return prefix + networkIp;
      });
    }
  }

  // Fallback: If Next.js reaches Starting... after Local without a Network line, inject it before Starting...
  if (sawLocal && !sawNetwork && /Starting\.\.\./i.test(line)) {
    sawNetwork = true;
    if (networkIp) {
      try {
        process.stdout.write(`  - Network:      http://${networkIp}:${port}\n\n`);
      } catch (e) {}
    }
  }

  try {
    process.stdout.write(output);
  } catch (e) {
    if (e.code === 'EPIPE') process.exit(0);
  }
}

child.stdout.on('data', (chunk) => {
  buffer += chunk.toString();
  // Split on \r or \n but preserve line terminators
  const parts = buffer.split(/(?<=\r|\n)/);
  // Keep the last part in buffer if it does not end with a newline/carriage return
  if (!/(?:\r|\n)$/.test(buffer)) {
    buffer = parts.pop() || '';
  } else {
    buffer = '';
  }

  for (const part of parts) {
    processLine(part);
  }
});

child.stdout.on('end', () => {
  if (buffer) {
    processLine(buffer);
    buffer = '';
  }
});

// 6. Graceful shutdown and signal forwarding
let isShuttingDown = false;
function handleShutdown(signal) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  if (child && !child.killed) {
    try {
      child.kill(signal || 'SIGINT');
    } catch (e) {}
  }
}

process.on('SIGINT', () => handleShutdown('SIGINT'));
process.on('SIGTERM', () => handleShutdown('SIGTERM'));
process.on('exit', () => handleShutdown('SIGTERM'));

child.on('error', (err) => {
  console.error('[SPY Salon Dev] Failed to start Next.js process:', err);
  process.exit(1);
});

child.on('exit', (code, signal) => {
  process.exit(code !== null ? code : (signal ? 1 : 0));
});
