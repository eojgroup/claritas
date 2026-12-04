# Private machine translation in GKE

Translation uses LibreTranslate 1.10.0 / Argos Translate in the existing Claritas
GKE cluster. Briefing generation and podcast extraction keep their existing
providers. There is no GPU or general-purpose generation model in this change.

## Capacity and cost

`infra/gcp/terraform/translation.tf` adds one private 4 GB e2-medium Spot node
in the existing region and VPC. A taint keeps application workloads off it;
the translator selects only this node. It has a 30 GB standard boot disk and a
50 GiB persistent model disk. There is no public service IP or new load balancer.

The planning estimate is **US$15–25/month extra**, before tax, using 730 compute
hours and storage, with light incremental network/logging use. This is not a
fixed quote: Spot rates, currency, data traffic and actual storage use can change.
See [Google compute pricing](https://cloud.google.com/products/compute/pricing/general-purpose),
[Spot pricing](https://cloud.google.com/spot-vms/pricing) and
[disk pricing](https://cloud.google.com/compute/disks-image-pricing).

Model files persist through Spot replacement. A single Gunicorn worker handles
one request, then exits so translation models from many source languages cannot
accumulate in RAM. The master starts another worker. This trades cold-load
latency for bounded memory use. There is no automatic resize or paid inference
fallback. If capacity is unavailable, cached translations and original source
text remain available while durable pending work retries.

## Deployment and verification

Terraform creates the isolated pool before the serialized GKE release. The
release applies `infra/k8s/translation.yaml`, installs all models supplied by
the model index to the persistent volume, waits for readiness, and runs
`infra/scripts/verify-translation.py` inside the cluster. The check covers French,
Spanish, Arabic, Russian, Chinese and German to English, including numeric
preservation, target script and empty/unchanged-output checks. Numeric terms
are supplied as identity glossary entries so a model cannot spell out or
substitute source quantities before the strict numeric-evidence checks. It prints timings
and translated samples for review. The release rejects container restarts/OOM
before applying the application ConfigMap that selects local translation.

Health/smoke checks do not prove semantic quality in every language. Review
representative translations and unsupported source-language counts after
activation, and monitor peak memory, retries, latency and pending-queue age.
LibreTranslate has finite model coverage. Unsupported languages retain their
source text and retry state; they are not routed to an external model.

The tracked ConfigMap selects:

```yaml
NEWS_TRANSLATION_PROVIDER: "libretranslate"
TRANSLATION_SERVICE_URL: "http://claritas-translation:5000"
```

API and worker use the same private service and retained translation cache.
News acquisition does not wait for translation. The local adapter makes no
OpenRouter completion or quota requests and does not require an OpenRouter key.
Each chunk has a 90-second deadline and up to ten items. Successful items persist
before omitted or failed items retry. Work limits remain in PostgreSQL, capped
at 500 chunks/day (450 automatic) and two million source/prompt characters/day.
These are CPU workload limits, not API charges. On-demand source excerpts are
translated faithfully and capped by the existing presentation word limit;
no article bodies are fetched and no new summary claims are synthesized.

Verify `item_translation.provider='libretranslate'`, model `argos-translate`,
unchanged source hashes, and generation metadata `external_api_cost=0` on newly
translated rows. The metadata means no inference API fee; hosting still costs
money. Existing cached OpenRouter translations remain valid until their source
changes. Explicit `NEWS_TRANSLATION_PROVIDER=openrouter` remains a manual legacy
rollback path and is never selected automatically after local-service failure.

Operational inspection:

```sh
kubectl -n claritas get pods -l app=claritas-translation -o wide
kubectl -n claritas logs statefulset/claritas-translation -c install-models --tail=50
kubectl -n claritas logs statefulset/claritas-translation -c translation --tail=50
kubectl -n claritas exec -i statefulset/claritas-translation -c translation -- ./venv/bin/python - < infra/scripts/verify-translation.py
```

References: [LibreTranslate API](https://docs.libretranslate.com/api/operations/translate/),
[installation](https://docs.libretranslate.com/guides/installation/),
[upstream worker lifecycle](https://github.com/LibreTranslate/LibreTranslate/blob/v1.10.0/scripts/entrypoint.sh).
