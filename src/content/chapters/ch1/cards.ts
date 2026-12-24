import type { CardDef } from '../../types';

export const cards: Record<string, CardDef> = {
  queueing: {
    id: 'queueing',
    sources: [{ title: 'M/M/1 queue (Wikipedia)', url: 'https://en.wikipedia.org/wiki/M/M/1_queue' }],
  },
  'load-balancing': {
    id: 'load-balancing',
    sources: [
      {
        title: 'AWS: Health checks for Application Load Balancer target groups',
        url: 'https://docs.aws.amazon.com/elasticloadbalancing/latest/application/target-group-health-checks.html',
      },
      { title: 'NGINX: ngx_http_upstream_module (server weight)', url: 'https://nginx.org/en/docs/http/ngx_http_upstream_module.html' },
    ],
  },
  'cache-aside': {
    id: 'cache-aside',
    sources: [
      {
        title: 'AWS whitepaper: Database caching strategies using Redis — Caching patterns',
        url: 'https://docs.aws.amazon.com/whitepapers/latest/database-caching-strategies-using-redis/caching-patterns.html',
      },
      { title: 'Amazon ElastiCache: Caching strategies', url: 'https://docs.aws.amazon.com/AmazonElastiCache/latest/mem-ug/Strategies.html' },
    ],
  },
  autoscaling: {
    id: 'autoscaling',
    sources: [
      {
        title: 'Amazon EC2 Auto Scaling: Target tracking scaling policies',
        url: 'https://docs.aws.amazon.com/autoscaling/ec2/userguide/as-scaling-target-tracking.html',
      },
      {
        title: 'Amazon EC2 Auto Scaling: Default instance warmup',
        url: 'https://docs.aws.amazon.com/autoscaling/ec2/userguide/ec2-auto-scaling-default-instance-warmup.html',
      },
      { title: 'Amazon EC2 Reserved Instances', url: 'https://aws.amazon.com/ec2/pricing/reserved-instances/' },
    ],
  },
  headroom: {
    id: 'headroom',
    sources: [
      {
        title: 'Google SRE book, Appendix B: A Collection of Best Practices for Production Services',
        url: 'https://sre.google/sre-book/service-best-practices/',
      },
    ],
  },
};
