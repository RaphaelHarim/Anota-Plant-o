/** Testes de API ponta a ponta contra PostgreSQL e Redis reais. */
module.exports = {
  rootDir: '.',
  testRegex: '.*\\.e2e-spec\\.ts$',
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/../tsconfig.json' }] },
  testEnvironment: 'node',
  globalSetup: '<rootDir>/global-setup.js',
  setupFiles: ['<rootDir>/test-env.js'],
  testTimeout: 30000,
};
