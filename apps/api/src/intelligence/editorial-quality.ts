// Shared JS/PostgreSQL patterns, applied to bounded publisher text. A team
// named "Shanghai Port" is not evidence of maritime disruption.
const token = (body: string) => `(^|[^a-z0-9])(${body})([^a-z0-9]|$)`;
const versus = token("vs[.]?|versus");
const sport = `${token("football|soccer|steelers|pohang|premier league|uefa|fifa|afc|acl elite|basketball|nba|nfl|rugby|cricket|tennis|lineups?|goals?|gol|goles|prediksi|predictions?")}|trực tiếp|cakhia`;
const listing = token("livescores?|match predictions?|16 bora");
const incident = token("killed|kills|dead|deaths?|injur[a-z]*|explosion|attacks?|evacuat[a-z]*|collapse[a-z]*|outage|earthquake|flood[a-z]*|boycott[a-z]*|corruption|doping|ransomware");
const review = `${token("gameplay|walkthrough|playthrough|game review|movie review|film review")}|${String.raw`\((ps[345]|xbox|nintendo switch)\)`}`;
const pc = String.raw`\(pc\)`;
const gameContext = token("games?|gaming|steam|playthrough|walkthrough|reich|paperikenraali");
const quoteListing = token("stock quotes?|share quotes?|stock price today|share price today");
const marketDevelopment = token("surges?|jumps?|rally|rallies|rallied|falls?|fell|drops?|plunges?|crashes?|record|after|earnings|results|announces?|merger|acquisition|bankruptcy");
const match = (pattern: string, text: string) => new RegExp(pattern, "iu").test(text);

export function isEditorialReporting(title: string, summary = ""): boolean {
  const headline = title.slice(0, 1000);
  const text = `${headline} ${summary.slice(0, 3000)}`;
  if (match(review, headline) || match(pc, headline) && match(gameContext, headline)) return false;
  if (match(quoteListing, headline) && !match(marketDevelopment, headline)) return false;
  return !((match(versus, headline) && match(sport, headline) || match(listing, headline)) && !match(incident, text));
}

export function editorialReportingSql(alias: string): string {
  if (!/^[a-z_][a-z0-9_]*$/i.test(alias)) throw Error("Invalid reporting SQL alias.");
  const headline = `left(COALESCE(${alias}.title,''),1000)`;
  const text = `(${headline}||' '||left(COALESCE(${alias}.summary,''),3000))`;
  const literal = (value: string) => `'${value.replace(/'/g, "''")}'`;
  return `(NOT (${headline} ~* ${literal(review)} OR (${headline} ~* ${literal(pc)} AND ${headline} ~* ${literal(gameContext)}))
    AND NOT (${headline} ~* ${literal(quoteListing)} AND NOT (${headline} ~* ${literal(marketDevelopment)})) AND NOT (
    ((${headline} ~* ${literal(versus)} AND ${headline} ~* ${literal(sport)}) OR ${headline} ~* ${literal(listing)})
    AND NOT (${text} ~* ${literal(incident)})))`;
}
