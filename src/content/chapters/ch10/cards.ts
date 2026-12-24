import type { CardDef, CardSource } from '../../types';

const src = (title: string, url: string): CardSource => ({ title, url });

/** Chapter 10 knowledge cards. Every source below was opened and checked when the card was written (2026-12-23). */
export const cards: Record<string, CardDef> = {
  'gpu-queue': {
    id: 'gpu-queue',
    sources: [
      src('Amazon EC2: Troubleshoot instance launch issues (InsufficientInstanceCapacity)', 'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/troubleshooting-launch.html'),
      src('NVIDIA: Reducing Cold Start Latency for LLM Inference', 'https://developer.nvidia.com/blog/reducing-cold-start-latency-for-llm-inference-with-nvidia-runai-model-streamer/'),
      src('Amazon EC2: On-Demand Capacity Reservations', 'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-capacity-reservations.html'),
      src('Amazon EC2: Capacity Blocks for ML', 'https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-capacity-blocks.html'),
      src('Kubernetes Gateway API Inference Extension (serving priority)', 'https://gateway-api-inference-extension.sigs.k8s.io/'),
      src('GKE: Best practices for autoscaling LLM inference on GPUs', 'https://docs.cloud.google.com/kubernetes-engine/docs/best-practices/machine-learning/inference/autoscaling'),
      src('Amazon EC2 On-Demand pricing (m7i.2xlarge, g5.48xlarge, p5.48xlarge)', 'https://aws.amazon.com/ec2/pricing/on-demand/'),
    ],
  },
  'continuous-batching': {
    id: 'continuous-batching',
    sources: [
      src('Orca: A Distributed Serving System for Transformer-Based Generative Models (OSDI 2022)', 'https://www.usenix.org/system/files/osdi22-yu.pdf'),
      src('NVIDIA Triton Inference Server: Batchers', 'https://docs.nvidia.com/deeplearning/triton-inference-server/user-guide/docs/user_guide/batcher.html'),
      src('Efficient Memory Management for LLM Serving with PagedAttention (vLLM)', 'https://arxiv.org/abs/2309.06180'),
    ],
  },
  'ttft-tpot': {
    id: 'ttft-tpot',
    sources: [
      src('NVIDIA NIM: LLM benchmarking metrics', 'https://docs.nvidia.com/nim/benchmarking/llm/metrics'),
      src('vLLM: Optimization and Tuning (chunked prefill)', 'https://docs.vllm.ai/en/latest/configuration/optimization/'),
      src('MLPerf Inference rules', 'https://github.com/mlcommons/inference_policies/blob/master/inference_rules.adoc'),
      src('HTML Standard: Server-sent events', 'https://html.spec.whatwg.org/multipage/server-sent-events.html'),
      src('nginx: proxy_buffering', 'https://nginx.org/en/docs/http/ngx_http_proxy_module.html'),
      src('AWS Application Load Balancer attributes (idle timeout)', 'https://docs.aws.amazon.com/elasticloadbalancing/latest/application/application-load-balancers.html'),
    ],
  },
  'model-routing': {
    id: 'model-routing',
    sources: [
      src('RouteLLM: Learning to Route LLMs with Preference Data', 'https://arxiv.org/abs/2406.18665'),
      src('FrugalGPT: How to Use Large Language Models While Reducing Cost and Improving Performance', 'https://arxiv.org/abs/2305.05176'),
    ],
  },
  'semantic-cache': {
    id: 'semantic-cache',
    sources: [
      src('GPTCache: An Open-Source Semantic Cache for LLM Applications', 'https://aclanthology.org/2023.nlposs-1.24.pdf'),
      src('vCache: Verified Semantic Prompt Caching', 'https://arxiv.org/abs/2502.03771'),
      src('Azure API Management: llm-semantic-cache-lookup policy', 'https://learn.microsoft.com/en-us/azure/api-management/llm-semantic-cache-lookup-policy'),
    ],
  },
  'inference-capacity': {
    id: 'inference-capacity',
    sources: [
      src('Google SRE Book, ch. 21: Handling Overload', 'https://sre.google/sre-book/handling-overload/'),
      src('GKE: About GKE Inference Gateway', 'https://docs.cloud.google.com/kubernetes-engine/docs/concepts/about-gke-inference-gateway'),
    ],
  },
};
