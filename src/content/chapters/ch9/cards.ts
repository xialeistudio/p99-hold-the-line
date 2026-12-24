import type { CardDef } from '../../types';

/** Chapter 9 knowledge cards. Every source below was opened and checked when the card was written. */
export const cards: Record<string, CardDef> = {
  'speed-of-light': {
    id: 'speed-of-light',
    sources: [
      { title: 'Azure network round-trip latency statistics', url: 'https://learn.microsoft.com/en-us/azure/networking/azure-network-latency' },
      { title: 'RFC 9293: Transmission Control Protocol (three-way handshake)', url: 'https://www.rfc-editor.org/rfc/rfc9293' },
      { title: 'RFC 8446: TLS 1.3 (full handshake)', url: 'https://www.rfc-editor.org/rfc/rfc8446' },
      { title: 'Amazon CloudFront: request and response behavior for custom origins (persistent connections)', url: 'https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/RequestAndResponseBehaviorCustomOrigin.html' },
      { title: 'AWS blog: Dynamic Whole Site Delivery with Amazon CloudFront', url: 'https://aws.amazon.com/blogs/networking-and-content-delivery/dynamic-whole-site-delivery-with-amazon-cloudfront/' },
    ],
  },
  'cross-region-replication': {
    id: 'cross-region-replication',
    sources: [
      { title: 'Using Amazon Aurora Global Database', url: 'https://docs.aws.amazon.com/AmazonRDS/latest/AuroraUserGuide/aurora-global-database.html' },
      { title: 'Azure Cosmos DB: consistency levels (session consistency and session tokens)', url: 'https://learn.microsoft.com/en-us/azure/cosmos-db/consistency-levels' },
    ],
  },
  'quorum-commit': {
    id: 'quorum-commit',
    sources: [
      { title: 'MySQL 8.4 Reference Manual: Semisynchronous Replication', url: 'https://dev.mysql.com/doc/refman/8.4/en/replication-semisync.html' },
      { title: 'MySQL 8.4 Reference Manual: Replication Source Options (rpl_semi_sync_source_timeout)', url: 'https://dev.mysql.com/doc/refman/8.4/en/replication-options-source.html' },
      { title: 'PostgreSQL documentation: synchronous_standby_names (FIRST, ANY)', url: 'https://www.postgresql.org/docs/current/runtime-config-replication.html' },
      { title: 'Spanner documentation: Replication', url: 'https://docs.cloud.google.com/spanner/docs/replication' },
      { title: 'Ongaro & Ousterhout: In Search of an Understandable Consensus Algorithm (Raft)', url: 'https://raft.github.io/raft.pdf' },
    ],
  },
  'cap-partition': {
    id: 'cap-partition',
    sources: [
      { title: 'Gilbert & Lynch: Brewer\'s Conjecture and the Feasibility of Consistent, Available, Partition-Tolerant Web Services', url: 'https://www.comp.nus.edu.sg/~gilbert/pubs/BrewersConjecture-SigAct.pdf' },
      { title: 'Eric Brewer: CAP Twelve Years Later: How the "Rules" Have Changed', url: 'https://www.infoq.com/articles/cap-twelve-years-later-how-the-rules-have-changed/' },
      { title: 'DeCandia et al.: Dynamo: Amazon\'s Highly Available Key-value Store (SOSP 2007)', url: 'https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf' },
      { title: 'GitHub: October 21 post-incident analysis (2018)', url: 'https://github.blog/2018-10-30-oct21-post-incident-analysis/' },
    ],
  },
  'split-brain': {
    id: 'split-brain',
    sources: [
      { title: 'Ongaro & Ousterhout: In Search of an Understandable Consensus Algorithm (Raft)', url: 'https://raft.github.io/raft.pdf' },
      { title: 'Burrows: The Chubby Lock Service for Loosely-Coupled Distributed Systems (OSDI 2006)', url: 'https://static.googleusercontent.com/media/research.google.com/en//archive/chubby-osdi06.pdf' },
      { title: 'etcd documentation: Tuning (election timeout)', url: 'https://etcd.io/docs/v3.5/tuning/' },
      { title: 'Spanner documentation: Replication (witness replicas)', url: 'https://docs.cloud.google.com/spanner/docs/replication' },
      { title: 'Martin Kleppmann: How to do distributed locking (fencing tokens)', url: 'https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html' },
    ],
  },
  'cell-architecture': {
    id: 'cell-architecture',
    sources: [
      { title: 'AWS Well-Architected: What is a cell-based architecture?', url: 'https://docs.aws.amazon.com/wellarchitected/latest/reducing-scope-of-impact-with-cell-based-architecture/what-is-a-cell-based-architecture.html' },
      { title: 'AWS Well-Architected: Why use a cell-based architecture?', url: 'https://docs.aws.amazon.com/wellarchitected/latest/reducing-scope-of-impact-with-cell-based-architecture/why-to-use-a-cell-based-architecture.html' },
      { title: 'AWS Well-Architected: Cell routing', url: 'https://docs.aws.amazon.com/wellarchitected/latest/reducing-scope-of-impact-with-cell-based-architecture/cell-routing.html' },
    ],
  },
  'static-stability': {
    id: 'static-stability',
    sources: [
      { title: 'Amazon Builders\' Library: Static stability using Availability Zones', url: 'https://aws.amazon.com/builders-library/static-stability-using-availability-zones/' },
      { title: 'AWS whitepaper: Fault Isolation Boundaries, static stability', url: 'https://docs.aws.amazon.com/whitepapers/latest/aws-fault-isolation-boundaries/static-stability.html' },
      { title: 'AWS: Summary of the Amazon DynamoDB Service Disruption in the Northern Virginia (US-EAST-1) Region (October 2025)', url: 'https://aws.amazon.com/message/101925/' },
    ],
  },
};
