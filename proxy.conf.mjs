const tls = process.argv.includes('--ssl');

export default [
  {
    // '/api/', not '/api': contexts are path prefixes, and '/api' would also send lazy chunks such as
    // /api-detail.component-*.js to the backend.
    context: ['/api/', '/services', '/management', '/v3/api-docs', '/swagger-ui', '/h2-console', '/auth', '/health'],
    target: `http${tls ? 's' : ''}://localhost:8088`,
    secure: false,
    changeOrigin: tls,
  },
];
