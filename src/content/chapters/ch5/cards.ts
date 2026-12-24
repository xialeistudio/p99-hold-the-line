import type { CardDef } from '../../types';

// Every factual claim in the card text was checked against these primary sources.
export const cards: Record<string, CardDef> = {
  'golden-signals': {
    id: 'golden-signals',
    sources: [{ title: 'Google SRE book, ch. 6: Monitoring Distributed Systems', url: 'https://sre.google/sre-book/monitoring-distributed-systems/' }],
  },
  'tail-at-scale': {
    id: 'tail-at-scale',
    sources: [
      { title: 'Dean & Barroso, The Tail at Scale (CACM 56(2), 2013)', url: 'https://research.google/pubs/pub40801/' },
      { title: 'Sigelman et al., Dapper, a Large-Scale Distributed Systems Tracing Infrastructure (2010)', url: 'https://research.google/pubs/pub36356/' },
    ],
  },
  'slo-alerting': {
    id: 'slo-alerting',
    sources: [
      { title: 'Google SRE book, ch. 6: Monitoring Distributed Systems', url: 'https://sre.google/sre-book/monitoring-distributed-systems/' },
      { title: 'Google SRE Workbook, ch. 5: Alerting on SLOs', url: 'https://sre.google/workbook/alerting-on-slos/' },
    ],
  },
  'black-box-monitoring': {
    id: 'black-box-monitoring',
    sources: [
      { title: 'Google SRE book, ch. 6: Monitoring Distributed Systems', url: 'https://sre.google/sre-book/monitoring-distributed-systems/' },
      { title: 'Amazon CloudWatch Synthetics canaries', url: 'https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/CloudWatch_Synthetics_Canaries.html' },
    ],
  },
};
