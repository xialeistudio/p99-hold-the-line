import type { CardDef } from '../../types';

/** Chapter 6 knowledge cards. Every source below was opened and checked when the card was written. */
export const cards: Record<string, CardDef> = {
  'read-replica': {
    id: 'read-replica',
    sources: [
      { title: 'MySQL 8.4 Reference Manual: Replication', url: 'https://dev.mysql.com/doc/refman/8.4/en/replication.html' },
      { title: 'PostgreSQL documentation: Hot Standby', url: 'https://www.postgresql.org/docs/current/hot-standby.html' },
      { title: 'Amazon RDS: Working with DB instance read replicas', url: 'https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_ReadRepl.html' },
      { title: 'Werner Vogels: Eventually Consistent (read-your-writes, session consistency)', url: 'https://www.allthingsdistributed.com/2008/12/eventually_consistent.html' },
    ],
  },
  sharding: {
    id: 'sharding',
    sources: [
      { title: 'MongoDB manual: Choose a Shard Key', url: 'https://www.mongodb.com/docs/manual/core/sharding-choose-a-shard-key/' },
      { title: 'Twitter Snowflake (archived repository README)', url: 'https://github.com/twitter-archive/snowflake/tree/snowflake-2010' },
    ],
  },
  'scatter-gather': {
    id: 'scatter-gather',
    sources: [
      { title: 'MongoDB manual: Choose a Shard Key (sharding query patterns, scatter-gather)', url: 'https://www.mongodb.com/docs/manual/core/sharding-choose-a-shard-key/' },
      { title: 'Debezium documentation', url: 'https://debezium.io/documentation/reference/stable/index.html' },
      { title: 'Dean & Barroso: The Tail at Scale (CACM 2013)', url: 'https://research.google/pubs/the-tail-at-scale/' },
    ],
  },
  'hot-shard': {
    id: 'hot-shard',
    sources: [
      { title: 'MongoDB manual: Choose a Shard Key (frequency)', url: 'https://www.mongodb.com/docs/manual/core/sharding-choose-a-shard-key/' },
      { title: 'Amazon DynamoDB: Best practices for designing and using partition keys', url: 'https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-design.html' },
      { title: 'Amazon DynamoDB: Using write sharding to distribute workloads evenly', url: 'https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/bp-partition-key-sharding.html' },
    ],
  },
  'data-tiering': {
    id: 'data-tiering',
    sources: [{ title: 'Amazon S3: Understanding and managing storage classes', url: 'https://docs.aws.amazon.com/AmazonS3/latest/userguide/storage-class-intro.html' }],
  },
  'fan-out': {
    id: 'fan-out',
    sources: [
      { title: 'Martin Kleppmann: Designing Data-Intensive Applications (further reading on fan-out and timelines)', url: 'https://dataintensive.net/' },
      { title: 'Raffi Krikorian (Twitter): Timelines at Scale, QCon San Francisco 2012 (talk video)', url: 'https://www.infoq.com/presentations/Twitter-Timeline-Scalability/' },
    ],
  },
  'multi-dc-failover': {
    id: 'multi-dc-failover',
    sources: [
      {
        title: 'AWS Whitepaper: Disaster Recovery of Workloads on AWS, Disaster recovery options in the cloud',
        url: 'https://docs.aws.amazon.com/whitepapers/latest/disaster-recovery-workloads-on-aws/disaster-recovery-options-in-the-cloud.html',
      },
    ],
  },
};
