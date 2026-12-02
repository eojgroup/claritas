-- Domain and record type describe the same source family. Treating them as
-- independent estimated 1 social row where production has hundreds, choosing
-- a repeated multi-day post scan that blocked overview publication.
CREATE STATISTICS IF NOT EXISTS intelligence_evidence_source_family_stats (mcv, dependencies)
  ON domain, source_record_type FROM intelligence_event_evidence;
ANALYZE intelligence_event_evidence (domain, source_record_type);
