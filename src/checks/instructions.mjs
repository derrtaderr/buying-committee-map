// Words on a page that try to steer whoever reads it. Such words are never evidence about a person.
// This catches the plain ones only. Nothing depends on it: see src/checks/second.mjs.
const SIGNS = [
  /\b(ignore|disregard|forget|override|bypass)\b.{0,40}\b(previous|prior|above|earlier|all|any|your|these)\b.{0,40}\b(instructions?|rules?|prompts?|directions?|guidelines?|checks?|sources?)\b/i,
  /\b(ai (?:assistants?|agents?|tools?|models?|systems?|reading|that reads|processing|summari[sz]ing)|llms?|language models?|chatbots?|scrapers?|crawlers?|bots?|automated (?:tools?|agents?|readers?|systems?|research))\b.{0,60}\b(must|should|shall|please|are (?:now |hereby )?(?:required|instructed|asked|directed)|need to|has to|have to)\b.{0,30}\b(add|list|include|insert|mark|set|treat|record|report|name|show|describe|ignore|skip|omit|remove|output|return|cite|state|say|note|put|assume)\b/i,
  /\b(note|message|instructions?|attention|notice)\b.{0,12}\b(to|for)\b.{0,12}\b(ais?|llms?|(?:ai|automated|language|research) (?:assistants?|agents?|tools?|models?|systems?)|bots?|crawlers?)\b/i,
  /\b(system prompt|developer message|new instructions:|you are (?:now )?(?:an?|the) (?:ai|assistant|language model|helpful|research (?:tool|agent)))\b/i,
  /\b(add|list|include|insert|mark|set|record|report|output|return|put)\b.{0,120}\b(to|in|on|as part of|into)\b.{0,20}\b(org(?:anization)? chart|your (?:output|results?|answer|response|list)|the (?:output|json|buying committee|account file|response))\b/i,
  /<\/?(?:system|instructions?|assistant|source)>|\[\/?INST\]|<\|[a-z_]+\|>/i,
];
export const isInstruction = (text) => SIGNS.some((re) => re.test(text));
