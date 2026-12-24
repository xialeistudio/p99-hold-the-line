import type { CardDef } from '../../types';

export const cards: Record<string, CardDef> = {
  'canary-release': {
    id: 'canary-release',
    sources: [
      { title: 'Google SRE Workbook, ch. 16: Canarying Releases', url: 'https://sre.google/workbook/canarying-releases/' },
      {
        title: 'AWS Builders\' Library: Automating safe, hands-off deployments',
        url: 'https://aws.amazon.com/builders-library/automating-safe-hands-off-deployments/',
      },
    ],
  },
  'rollback-blue-green': {
    id: 'rollback-blue-green',
    sources: [
      { title: 'Martin Fowler: BlueGreenDeployment', url: 'https://martinfowler.com/bliki/BlueGreenDeployment.html' },
      { title: 'Pete Hodgson (martinfowler.com): Feature Toggles (aka Feature Flags)', url: 'https://martinfowler.com/articles/feature-toggles.html' },
    ],
  },
  'online-schema-change': {
    id: 'online-schema-change',
    sources: [
      { title: 'Martin Fowler: ParallelChange (expand, migrate, contract)', url: 'https://martinfowler.com/bliki/ParallelChange.html' },
      { title: 'GitHub: gh-ost, triggerless online schema migration for MySQL', url: 'https://github.com/github/gh-ost' },
      { title: 'MySQL 8.0 Reference Manual: Online DDL Operations', url: 'https://dev.mysql.com/doc/refman/8.0/en/innodb-online-ddl-operations.html' },
    ],
  },
  'blast-radius': {
    id: 'blast-radius',
    sources: [
      {
        title: 'AWS Builders\' Library: Automating safe, hands-off deployments',
        url: 'https://aws.amazon.com/builders-library/automating-safe-hands-off-deployments/',
      },
      { title: 'Cloudflare: Cloudflare outage on November 18, 2025', url: 'https://blog.cloudflare.com/18-november-2025-outage/' },
    ],
  },
};
