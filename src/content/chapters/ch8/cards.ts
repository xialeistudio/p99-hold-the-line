import type { CardDef } from '../../types';

// Every claim in the card text was checked against these sources (see docs/engine.md §7).
export const cards: Record<string, CardDef> = {
  'zero-trust': {
    id: 'zero-trust',
    sources: [
      { title: 'NIST SP 800-207: Zero Trust Architecture', url: 'https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-207.pdf' },
      { title: 'Google: BeyondCorp, a new approach to enterprise security', url: 'https://research.google/pubs/beyondcorp-a-new-approach-to-enterprise-security/' },
      { title: 'RFC 7662: OAuth 2.0 Token Introspection', url: 'https://www.rfc-editor.org/rfc/rfc7662' },
      { title: 'RFC 7519: JSON Web Token (JWT)', url: 'https://www.rfc-editor.org/rfc/rfc7519' },
    ],
  },
  'bot-defense': {
    id: 'bot-defense',
    sources: [
      {
        title: 'OWASP Automated Threat Handbook v1.3',
        url: 'https://raw.githubusercontent.com/OWASP/www-project-automated-threats-to-web-applications/master/assets/files/EN/automated-threat-handbook-EN-1v30.pdf',
      },
      { title: 'Google: Building Secure and Reliable Systems, ch. 10', url: 'https://google.github.io/building-secure-and-reliable-systems/raw/ch10.html' },
      { title: 'Cloudflare docs: Bot scores', url: 'https://developers.cloudflare.com/bots/concepts/bot-score/' },
    ],
  },
  'noisy-neighbor': {
    id: 'noisy-neighbor',
    sources: [
      { title: 'Azure Architecture Center: Noisy Neighbor antipattern', url: 'https://learn.microsoft.com/en-us/azure/architecture/antipatterns/noisy-neighbor/noisy-neighbor' },
      { title: 'Google SRE book, ch. 21: Handling Overload', url: 'https://sre.google/sre-book/handling-overload/' },
      {
        title: 'AWS Builders\' Library: Fairness in multi-tenant systems',
        url: 'https://builder.aws.com/content/3Eupj3d2bo4fEvlzYbICMZNhQ3B/fairness-in-multi-tenant-systems',
      },
    ],
  },
  'shuffle-sharding': {
    id: 'shuffle-sharding',
    sources: [
      {
        title: 'AWS Builders\' Library: Workload isolation using shuffle-sharding',
        url: 'https://builder.aws.com/content/3F06NpJ8YeoIGP8VHTw4n81pFn8/workload-isolation-using-shuffle-sharding',
      },
    ],
  },
  'defense-in-depth': {
    id: 'defense-in-depth',
    sources: [
      { title: 'Google: Building Secure and Reliable Systems, ch. 10', url: 'https://google.github.io/building-secure-and-reliable-systems/raw/ch10.html' },
      { title: 'AWS Best Practices for DDoS Resiliency: Application layer attacks', url: 'https://docs.aws.amazon.com/whitepapers/latest/aws-best-practices-ddos-resiliency/application-layer-attacks.html' },
      { title: 'AWS Best Practices for DDoS Resiliency: Mitigation techniques', url: 'https://docs.aws.amazon.com/whitepapers/latest/aws-best-practices-ddos-resiliency/mitigation-techniques.html' },
      { title: 'AWS Best Practices for DDoS Resiliency: Protecting your origin', url: 'https://docs.aws.amazon.com/whitepapers/latest/aws-best-practices-ddos-resiliency/protecting-your-origin-bp1-bp5.html' },
    ],
  },
};
