import fs from 'node:fs';
import path from 'node:path';

const colors = {
  reset: '\x1b[0m',
  cyan: '\x1b[36m',
  magenta: '\x1b[35m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  gray: '\x1b[90m',
  red: '\x1b[31m',
  bold: '\x1b[1m',
};

const SERVICES = {
  api: { key: 'api', label: '[API]', color: colors.cyan, file: 'api.log' },
  web: { key: 'web', label: '[WEB]', color: colors.magenta, file: 'web.log' },
  iot: { key: 'iot', label: '[IOT]', color: colors.green, file: 'iot.log' },
  worker: { key: 'iot', label: '[IOT]', color: colors.green, file: 'iot.log' },
  fire: { key: 'fire', label: '[FIRE]', color: colors.yellow, file: 'fire.log' },
};

function logSys(msg) {
  console.log(`${colors.gray}[SYS]   ${msg}${colors.reset}`);
}

const targetArg = (process.argv[2] || 'all').toLowerCase().replace(/^--?/, '');

const logsDir = path.resolve('logs');
if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir, { recursive: true });
}

function tailFile(filePath, prefix, showPrefix) {
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, '', { flag: 'a' });
  }

  let position = 0;
  let remaining = '';

  const printLine = (line) => {
    if (!line) return;
    if (showPrefix) {
      console.log(`${prefix} ${line}`);
    } else {
      console.log(line);
    }
  };

  const stat = fs.statSync(filePath);
  if (stat.size > 0) {
    const start = Math.max(0, stat.size - 10000);
    const initialBuf = Buffer.alloc(stat.size - start);
    const fd = fs.openSync(filePath, 'r');
    fs.readSync(fd, initialBuf, 0, initialBuf.length, start);
    fs.closeSync(fd);

    const initialText = initialBuf.toString('utf-8');
    const lines = initialText.split('\n');
    if (start > 0 && lines.length > 1) {
      lines.shift();
    }
    const tailLines = lines.slice(-40);
    for (const l of tailLines) {
      if (l.trim().length > 0) {
        printLine(l);
      }
    }
    position = stat.size;
  }

  fs.watchFile(filePath, { interval: 100 }, (curr) => {
    if (curr.size < position) {
      position = 0;
      remaining = '';
    }

    if (curr.size > position) {
      const readLength = curr.size - position;
      const buf = Buffer.alloc(readLength);
      let fd;
      try {
        fd = fs.openSync(filePath, 'r');
        fs.readSync(fd, buf, 0, readLength, position);
        fs.closeSync(fd);
      } catch {
        return;
      }
      position = curr.size;

      const text = remaining + buf.toString('utf-8');
      const lines = text.split('\n');
      remaining = lines.pop() ?? '';
      for (const line of lines) {
        if (line.length > 0) {
          printLine(line);
        }
      }
    }
  });
}

if (targetArg === 'all') {
  logSys(`Following all services (API, WEB, IOT, FIRE). Press Ctrl+C to exit.`);
  const tracked = [SERVICES.api, SERVICES.web, SERVICES.iot, SERVICES.fire];
  for (const svc of tracked) {
    const filePath = path.join(logsDir, svc.file);
    const formattedPrefix = `${svc.color}${svc.label.padEnd(8)}${colors.reset}`;
    tailFile(filePath, formattedPrefix, true);
  }
} else {
  const svc = SERVICES[targetArg];
  if (!svc) {
    console.error(
      `${colors.red}[SYS] Unknown service: "${targetArg}". Valid options: api, web, iot, fire, all${colors.reset}`,
    );
    process.exit(1);
  }

  const filePath = path.join(logsDir, svc.file);
  logSys(
    `Following ${svc.label} logs from ${path.relative(process.cwd(), filePath)} (Ctrl+C to exit)`,
  );
  const formattedPrefix = `${svc.color}${svc.label.padEnd(8)}${colors.reset}`;
  tailFile(filePath, formattedPrefix, false);
}

process.on('SIGINT', () => {
  process.exit(0);
});
process.on('SIGTERM', () => {
  process.exit(0);
});
