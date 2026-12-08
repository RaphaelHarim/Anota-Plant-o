/**
 * Prepara o banco de teste: aplica migrations pendentes (não destrutivo) e sincroniza o catálogo RBAC.
 * A limpeza de dados entre suítes é feita por resetState(), restrita a bancos cujo nome termina em "_test".
 */
const { execSync } = require('node:child_process');
const path = require('node:path');

module.exports = async () => {
  require('./test-env.js');
  const dbName = new URL(process.env.DATABASE_OWNER_URL).pathname.slice(1);
  if (!dbName.endsWith('_test')) throw new Error(`Recusado: banco de teste deve terminar em "_test" (recebido: ${dbName})`);
  const cwd = path.resolve(__dirname, '..');
  execSync('npx prisma migrate deploy', { cwd, env: process.env, stdio: 'pipe' });
  execSync('npx tsx prisma/seed.ts', { cwd, env: process.env, stdio: 'pipe' });
};
