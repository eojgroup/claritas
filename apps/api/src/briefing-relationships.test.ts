import test from "node:test";
import assert from "node:assert/strict";
process.env.DB_HOST ||= "localhost"; process.env.DB_NAME ||= "test"; process.env.DB_USER ||= "test"; process.env.DB_PASSWORD ||= "test";
const subject = import("./briefing-relationships");
test("briefings retain bounded recorded links only between selected events", async () => {
  const { attachBriefingRelationships } = await subject;
  const events = Array.from({length:7},(_,i) => ({id:String(i),title:`Event ${i}`}));
  const edge = (target: string, confidence = 0.8) => ({ from_event_id:"0",to_event_id:target,relationship:"same_entity",rationale:"Recorded shared entity",confidence });
  const result = attachBriefingRelationships(events,[edge("missing"),edge("0"),edge("1",0.2),edge("1",0.9),edge("2"),edge("3"),edge("4"),edge("5"),edge("6",NaN)]);
  assert.equal(result[0].related_events.length,4);
  assert.equal(result[0].related_events[0].event_id,"1");
  assert.equal(result[0].related_events[0].link_score,0.9);
  assert.match(result[0].related_events[0].boundary,/not proof of cause/);
  assert.deepEqual(result[1].related_events,[]);
});
