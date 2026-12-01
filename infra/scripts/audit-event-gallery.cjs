// Inspect one recent event with social media through the actual detail assembler.
// Force every connection read-only; print only public attribution and counts.
const {pool}=require('./dist/db');
pool.options.options='-c default_transaction_read_only=on -c jit=off';
pool.options.application_name='claritas-gallery-audit';
(async()=>{
  const {rows}=await pool.query(`WITH recent AS MATERIALIZED (
    SELECT id,posted_at FROM social_signal WHERE expires_at>now() AND jsonb_array_length(media)>0
    ORDER BY posted_at DESC LIMIT 50
  ) SELECT evidence.event_id FROM recent JOIN intelligence_event_evidence evidence
    ON evidence.domain='social' AND evidence.source_record_type='social_signal' AND evidence.source_record_id=recent.id::text
    ORDER BY recent.posted_at DESC LIMIT 1`);
  if(!rows.length){console.log(JSON.stringify({gallery_audit:'waiting_for_social_acquisition'}));return;}
  const {getIntelligenceEvent}=require('./dist/intelligence/service');
  const detail=await getIntelligenceEvent(rows[0].event_id);
  if(!detail)throw Error('Selected retained event could not be read');
  const images=detail.event_images||[];
  const social=images.find(image=>image.kind==='social');
  let imageAvailable=false;
  if(social && new URL(social.preview_url).hostname==='cdn.bsky.app') {
    const response=await fetch(social.preview_url,{method:'HEAD',signal:AbortSignal.timeout(15000)});
    imageAvailable=response.ok && (response.headers.get('content-type')||'').startsWith('image/');
  }
  console.log(JSON.stringify({gallery_audit:'checked',event_id:detail.event.id,title:detail.event.title,
    image_count:images.length,sources:images.map(image=>({kind:image.kind,source:image.source_name,time_label:image.time_label})),social_image_available:imageAvailable}));
  if(!social || !imageAvailable)process.exitCode=1;
})().catch(error=>{console.error(JSON.stringify({gallery_audit_error:error.code||error.message}));process.exitCode=1;}).finally(()=>pool.end());
