export default {
  testEnvironment: 'node',
  transform: {},
  moduleFileExtensions: ['js', 'mjs'],
  testMatch: ['**/test/**/*.test.js'],
  testPathIgnorePatterns: ['console.e2e.test.js', 'docs.e2e.test.js'],
  verbose: true,
  // Handle ESM imports from @noble packages
  moduleNameMapper: {
    '^@noble/curves/(.*)$': '<rootDir>/node_modules/@noble/curves/$1',
    '^@noble/post-quantum/(.*)$': '<rootDir>/node_modules/@noble/post-quantum/$1'
  },
  // Increase timeout for crypto operations
  testTimeout: 30000
};
