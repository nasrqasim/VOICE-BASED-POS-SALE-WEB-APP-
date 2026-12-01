const { spawn } = require('child_process');
const path = require('path');

const args = process.argv.slice(2);
const nextBin = path.join(__dirname, '..', 'node_modules', 'next', 'dist', 'bin', 'next');

const existingOpts = process.env.NODE_OPTIONS || '';
const flag = '--experimental-require-module';
const nodeOptions = existingOpts.includes(flag)
  ? existingOpts
  : `${existingOpts} ${flag}`.trim();

const child = spawn(process.execPath, [nextBin, ...args], {
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_OPTIONS: nodeOptions,
  },
});

child.on('exit', (code) => {
  process.exit(code ?? 0);
});
