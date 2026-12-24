import type { CardDef } from '../../types';

// Every source below was opened and checked when the card was written (December 2026).
export const cards: Record<string, CardDef> = {
  'message-queue': {
    id: 'message-queue',
    sources: [
      { title: 'Reactive Manifesto glossary: Back-Pressure', url: 'https://www.reactivemanifesto.org/glossary' },
      { title: 'Stripe: Receive Stripe events in your webhook endpoint (process events asynchronously with a queue)', url: 'https://docs.stripe.com/webhooks' },
    ],
  },
  idempotency: {
    id: 'idempotency',
    sources: [
      {
        title: 'Amazon SQS: at-least-once delivery',
        url: 'https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/standard-queues-at-least-once-delivery.html',
      },
      { title: 'Stripe API: Idempotent requests', url: 'https://docs.stripe.com/api/idempotent_requests' },
    ],
  },
  outbox: {
    id: 'outbox',
    sources: [{ title: 'microservices.io: Pattern: Transactional outbox', url: 'https://microservices.io/patterns/data/transactional-outbox.html' }],
  },
  'dead-letter-queue': {
    id: 'dead-letter-queue',
    sources: [
      {
        title: 'Amazon SQS: Using dead-letter queues',
        url: 'https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-dead-letter-queues.html',
      },
    ],
  },
  'delay-queue': {
    id: 'delay-queue',
    sources: [
      {
        title: 'Amazon SQS: Delay queues',
        url: 'https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-delay-queues.html',
      },
    ],
  },
  saga: {
    id: 'saga',
    sources: [
      { title: 'microservices.io: Pattern: Saga', url: 'https://microservices.io/patterns/data/saga.html' },
      { title: 'Garcia-Molina, Salem: Sagas (SIGMOD 1987), Princeton tech report', url: 'https://www.cs.princeton.edu/research/techreps/598' },
      { title: 'Stripe: Webhooks (duplicate events, event ordering, retries)', url: 'https://docs.stripe.com/webhooks' },
    ],
  },
};
