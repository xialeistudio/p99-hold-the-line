import type { CardDef } from '../../types';

const FLINK = 'https://nightlies.apache.org/flink/flink-docs-stable/docs';

/** Chapter 7 knowledge cards. Every claim in the card text was checked against the sources listed here. */
export const cards: Record<string, CardDef> = {
  'stream-windowing': {
    id: 'stream-windowing',
    sources: [
      { title: 'Apache Flink documentation: Windows', url: `${FLINK}/dev/datastream/operators/windows/` },
      { title: 'Akidau et al.: The Dataflow Model (VLDB 2015)', url: 'https://www.vldb.org/pvldb/vol8/p1792-Akidau.pdf' },
    ],
  },
  watermark: {
    id: 'watermark',
    sources: [
      { title: 'Apache Flink documentation: Timely Stream Processing', url: `${FLINK}/concepts/time/` },
      { title: 'Apache Flink documentation: Windows (allowed lateness)', url: `${FLINK}/dev/datastream/operators/windows/#allowed-lateness` },
      { title: 'Akidau et al.: The Dataflow Model (VLDB 2015)', url: 'https://www.vldb.org/pvldb/vol8/p1792-Akidau.pdf' },
      { title: 'Akidau et al.: MillWheel (VLDB 2013)', url: 'https://research.google.com/pubs/archive/41378.pdf' },
    ],
  },
  'exactly-once': {
    id: 'exactly-once',
    sources: [
      { title: 'Apache Flink documentation: Fault Tolerance via State Snapshots', url: `${FLINK}/learn-flink/fault_tolerance/` },
      { title: 'Apache Flink documentation: Stateful Stream Processing', url: `${FLINK}/concepts/stateful-stream-processing/` },
      { title: 'Apache Flink documentation: Kafka connector (delivery guarantees)', url: `${FLINK}/connectors/datastream/kafka/` },
      { title: 'Apache Kafka documentation: Design (message delivery semantics)', url: 'https://kafka.apache.org/43/design/design/' },
      { title: 'Carbone et al.: Lightweight Asynchronous Snapshots for Distributed Dataflows (2015)', url: 'https://arxiv.org/abs/1506.08603' },
    ],
  },
  'mixed-workload': {
    id: 'mixed-workload',
    sources: [
      { title: 'Verma et al.: Large-scale cluster management at Google with Borg (EuroSys 2015)', url: 'https://research.google.com/pubs/archive/43438.pdf' },
      { title: 'Kubernetes documentation: Pod Quality of Service Classes', url: 'https://kubernetes.io/docs/concepts/workloads/pods/pod-qos/' },
      { title: 'Google SRE book: Data Processing Pipelines', url: 'https://sre.google/sre-book/data-processing-pipelines/' },
      { title: 'Nathan Marz: How to beat the CAP theorem', url: 'https://nathanmarz.com/blog/how-to-beat-the-cap-theorem.html' },
      { title: 'Jay Kreps: Questioning the Lambda Architecture', url: 'https://www.oreilly.com/radar/questioning-the-lambda-architecture/' },
    ],
  },
  'feature-freshness': {
    id: 'feature-freshness',
    sources: [
      { title: 'Stripe: Shepherd, how Stripe adapted Chronon to scale ML feature development (2024)', url: 'https://stripe.dev/blog/shepherd-how-stripe-adapted-chronon-to-scale-ml-feature-development' },
      { title: 'Stripe: How we built it, Stripe Radar', url: 'https://stripe.dev/blog/how-we-built-it-stripe-radar' },
      {
        title: 'Apache Flink blog: Advanced Flink Application Patterns, case study of a fraud detection system (2020)',
        url: 'https://flink.apache.org/2020/01/15/advanced-flink-application-patterns-vol.1-case-study-of-a-fraud-detection-system/',
      },
    ],
  },
};
