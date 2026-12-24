import type { CardDef } from '../../types';

// Every claim in the card text was checked against these sources (see docs/engine.md §7).
export const cards: Record<string, CardDef> = {
  'timeouts-deadlines': {
    id: 'timeouts-deadlines',
    sources: [
      { title: 'Google SRE book, ch. 22: Addressing Cascading Failures', url: 'https://sre.google/sre-book/addressing-cascading-failures/' },
      { title: 'gRPC: Deadlines', url: 'https://grpc.io/docs/guides/deadlines/' },
    ],
  },
  'retry-backoff-budget': {
    id: 'retry-backoff-budget',
    sources: [
      {
        title: 'AWS Builders\' Library: Timeouts, retries, and backoff with jitter',
        url: 'https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter',
      },
      { title: 'Google SRE book, ch. 21: Handling Overload', url: 'https://sre.google/sre-book/handling-overload/' },
      { title: 'Google SRE book, ch. 22: Addressing Cascading Failures', url: 'https://sre.google/sre-book/addressing-cascading-failures/' },
    ],
  },
  'circuit-breaker': {
    id: 'circuit-breaker',
    sources: [
      { title: 'Martin Fowler: CircuitBreaker', url: 'https://martinfowler.com/bliki/CircuitBreaker.html' },
      {
        title: 'AWS Builders\' Library: Timeouts, retries, and backoff with jitter',
        url: 'https://builder.aws.com/content/3EumjoZascWd1oZiEgL8ORlv3qE/timeouts-retries-and-backoff-with-jitter',
      },
      { title: 'Google SRE book, ch. 22: Addressing Cascading Failures', url: 'https://sre.google/sre-book/addressing-cascading-failures/' },
    ],
  },
  bulkhead: {
    id: 'bulkhead',
    sources: [{ title: 'Azure Architecture Center: Bulkhead pattern', url: 'https://learn.microsoft.com/en-us/azure/architecture/patterns/bulkhead' }],
  },
  'load-shedding': {
    id: 'load-shedding',
    sources: [
      {
        title: 'AWS Builders\' Library: Using load shedding to avoid overload',
        url: 'https://builder.aws.com/content/3Eun1EEyX6p2e3VYNyRLSJzLuMV/using-load-shedding-to-avoid-overload',
      },
      { title: 'Google SRE book, ch. 21: Handling Overload', url: 'https://sre.google/sre-book/handling-overload/' },
      { title: 'Google SRE book, ch. 22: Addressing Cascading Failures', url: 'https://sre.google/sre-book/addressing-cascading-failures/' },
    ],
  },
  'flash-sale': {
    id: 'flash-sale',
    sources: [
      { title: 'Redis blog: How to tame the thundering herd problem', url: 'https://redis.io/blog/how-to-tame-the-thundering-herd-problem' },
      {
        title: 'AWS Builders\' Library: Caching challenges and strategies',
        url: 'https://builder.aws.com/content/3K9TeXp6strMiJ4vhakpRD7BQWO/caching-challenges-and-strategies',
      },
      { title: 'Wikipedia: Cache stampede', url: 'https://en.wikipedia.org/wiki/Cache_stampede' },
    ],
  },
};
