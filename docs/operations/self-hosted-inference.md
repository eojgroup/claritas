# CPU-only inference on Google Cloud

Claritas now has independent adapters for machine translation (LibreTranslate /
Argos Translate) and optional structured generation (Ollama). These are private
services; source data is not sent to a hosted inference fallback. Runtime
production configuration deliberately keeps the existing providers until a
private service has passed the checks below. Merging adapters does not activate
self-hosted translation.

## Translation deployment

The opt-in Terraform node pool in `infra/gcp/terraform/translation.tf` uses one
4 GB e2-medium Spot node in the existing Google Cloud region/VPC, with no GPU or
public node IP. It is disabled by default (`translation_host_enabled=false`).
The separate node avoids competing with the application's existing 2 GB nodes.
The monthly incremental cost includes Spot compute, the boot disk, model disk,
NAT traffic and logging; Spot pricing and availability vary. Check the current
London quote before enabling it. This is a minimum-cost benchmark configuration,
not a claim that all installed languages fit in memory under sustained use.

1. Inspect existing node capacity and the current regional quote. Review a
   Terraform plan with `translation_host_enabled=true` before applying; retain
   the flag in the reviewed configuration so a subsequent apply keeps the pool.
2. Apply `infra/k8s/optional/translation.yaml` explicitly. The normal application
   release does not apply optional manifests. The service is ClusterIP-only.
   Models persist on a 50 GiB disk through Spot replacement. First startup can
   take substantially longer while all models download; do not restrict the
   language list merely to make the health check pass.
3. From inside the cluster, check `/health` and `/languages` on
   `http://claritas-translation:5000`. Compare supported source/target pairs
   against recent ingested languages. LibreTranslate has finite model coverage;
   unsupported languages retain their original source text and retry state.
4. Test representative French, Spanish, Arabic, Russian, Chinese and other
   observed source languages, including regional variants, numbers, dates,
   short headlines, excerpts and mixed-language batches. Review quality with
   native-language samples. Measure cold/warm latency and peak memory across
   languages; confirm no OOM restarts within the manifest's 2.5 GiB limit.
   If it fails, keep the current provider and review a larger-node cost before
   increasing spend. Also test service interruption and Spot recovery.
5. Once verified, change the tracked ConfigMap to:

   ```yaml
   NEWS_TRANSLATION_PROVIDER: "libretranslate"
   TRANSLATION_SERVICE_URL: "http://claritas-translation:5000"
   ```

   Release/restart both API and worker. Verify newly stored `item_translation`
   rows show provider `libretranslate`, model `argos-translate`, unchanged source
   hashes and `external_api_cost: 0`. This means no inference API fee; Google
   Cloud compute/storage costs remain. Verify no translation completion or
   quota requests reach OpenRouter. Keep existing cached translations.

The durable queue, source-hash cache, quality checks, daily work limits and
bounded retries are shared with the old adapter. Translation is sequential,
with one 90-second deadline per chunk. A failed language does not discard other
successful items. Missing items retry through the existing worker. On-demand
summaries translate the retained source excerpt and cap it at the configured
word limit; they do not synthesize new claims or fetch article bodies.

For a local smoke test or a separate Google Compute Engine host,
`infra/local-inference.compose.yaml` provides the same translator with a model
volume. Ports bind to loopback by default. Only bind a private VPC address after
restricting access to the application; never publish an unauthenticated model
service on the Internet. Service origins reject public URLs and redirects.

## Briefings and podcast analysis

The existing OpenCode route remains selected until an economical local model
passes quality and latency checks. Translation uses specialized MT and does not
need a general-purpose LLM. On the small translation node, leave Ollama off.

Two optional settings support future cost choices:

- `BRIEFING_LLM_PROVIDER=digest` creates attributed source digests locally with
  no model calls. They explicitly describe the absence of AI synthesis. This
  changes editorial behavior, so it is optional, not a silent production switch.
- `BRIEFING_LLM_PROVIDER=ollama`, `LOCAL_LLM_URL=http://<private-service>:11434`
  and `LOCAL_LLM_MODEL=qwen3:4b` use schema-constrained JSON from a private model.
  The Compose `briefing-model` profile supplies an optional CPU-only host.
  Start it and explicitly pull the configured model before testing; it requires
  additional memory/compute beyond the translation node. Test actual complete
  briefing contexts for memory, truncation, attribution, hallucinations and
  latency before enabling. There is no fallback to paid/external inference.

`PODCAST_LLM_PROVIDER` can select its route independently. Existing metadata,
transcript ingestion and deterministic extraction remain available when model
analysis fails. Do not switch rich podcast extraction to a weaker model without
checking evidence offsets, claims, entity accuracy and unsupported languages.

References: [LibreTranslate installation](https://docs.libretranslate.com/guides/installation/),
[translation API](https://docs.libretranslate.com/api/operations/translate/),
[Google Spot pricing](https://cloud.google.com/spot-vms/pricing),
[Ollama structured outputs](https://ollama.com/blog/structured-outputs).
