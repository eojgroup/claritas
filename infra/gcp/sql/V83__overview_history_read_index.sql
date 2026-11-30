-- Background history scans include ended events. The active-only index cannot
-- serve those scans, so keyset batches were repeatedly scanning the full feed.
SET statement_timeout='5min';
CREATE INDEX CONCURRENTLY IF NOT EXISTS intelligence_event_feed_history_time_idx
  ON intelligence_event_feed(last_activity_time DESC,id);
ANALYZE intelligence_event_feed;
