import type { HeadlineTranslationPresentation } from "../lib/api";
import { translationStatusLabel } from "../lib/headlineTranslation";

/** Reader provenance stays glanceable; operational details belong in Admin. */
export default function HeadlineTranslation({ value }: {
  value: HeadlineTranslationPresentation;
  showOriginal?: boolean;
  showSummaryNotice?: boolean;
}) {
  const label = translationStatusLabel(value);
  if (!label) return null;
  return <span className="headline-translation" title={value.original_title || undefined}>{label}</span>;
}
