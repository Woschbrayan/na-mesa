// PM2: pm2 start deploy/ecosystem.config.cjs && pm2 save
const raiz = require('node:path').join(__dirname, '..');
module.exports = {
  apps: [{
    name: 'na-mesa',
    cwd: raiz,
    script: 'server/index.ts',
    interpreter: 'node',
    interpreter_args: '--import tsx --env-file=.env',
    // Uma instância só: os avisos em tempo real ficam na memória deste processo.
    instances: 1,
    exec_mode: 'fork',
    max_memory_restart: '500M',
    kill_timeout: 6000,
    env: { NODE_ENV: 'production' },
    time: true,
  }],
};
