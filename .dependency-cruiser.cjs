module.exports = {
  forbidden: [
    { name: 'A01-no-cycles', severity: 'error', from: {}, to: { circular: true } },
    { name: 'A01-resolve', severity: 'error', from: {}, to: { couldNotResolve: true } },
    {
      name: 'A01-no-app-dependencies',
      severity: 'error',
      from: { path: '^packages/' },
      to: { path: '^apps/' },
    },
    {
      name: 'A01-ui-is-independent',
      severity: 'error',
      from: { path: '^packages/ui/' },
      to: { path: '^packages/(?!ui/)' },
    },
    {
      name: 'A01-no-ui-in-client',
      severity: 'error',
      from: { path: '^packages/(client|contracts)/' },
      to: { path: '^packages/ui/|/node_modules/(react|react-dom|@ui-sdk)/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '(^|/)(dist|node_modules|coverage|\\.turbo)/' },
    tsPreCompilationDeps: true,
    enhancedResolveOptions: { exportsFields: ['exports'], conditionNames: ['types', 'import', 'default'] },
  },
}
