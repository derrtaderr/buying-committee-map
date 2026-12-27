// Money. Room is set aside before a call and settled after it, so a call that could pass the limit is never made.
import { PlainError } from './secrets.mjs';

// US dollars per million tokens, from platform.claude.com/docs/en/about-claude/pricing, read 2026-12-27.
export const PRICES_READ_ON = '2026-12-27';
export const MODELS = Object.freeze({
  'claude-opus-5-6': { in: 4, out: 20 },
  'claude-sonnet-5-6': { in: 2, out: 10 },
  // Prompts over 100,000 tokens cost more on this one.
  'claude-haiku-5-5': { in: 0.1, out: 0.5, over: 100_000, inOver: 0.5, outOver: 2.5 },
  'claude-fable-5-2': { in: 8, out: 40 },
});
export const SEARCH_USD = 0.01; // $10 per 1,000 searches, same page
export const APOLLO_USD = 0.02; // one credit; an estimate, since the price of a credit depends on the plan

export class LimitReached extends PlainError {}

export function tokensUsd(model, input, output) {
  const p = MODELS[model]; const big = p.over && input > p.over;
  return (input * (big ? p.inOver : p.in) + output * (big ? p.outOver : p.out)) / 1e6;
}
export function usageUsd(model, usage = {}) {
  // Nothing here asks for caching. If a cache write is ever billed, it costs a quarter more than input.
  const input = (usage.input_tokens ?? 0) + 1.25 * (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
  return tokensUsd(model, input, usage.output_tokens ?? 0) + SEARCH_USD * (usage.server_tool_use?.web_search_requests ?? 0);
}

export function makeBudget(limit) {
  if (!(Number.isFinite(limit) && limit > 0)) throw new PlainError('--max-cost needs an amount in dollars above zero, like --max-cost 2');
  let spent = 0; let held = 0; let passed = '';
  return {
    get spent() { return spent; }, limit,
    /** Runs `call` only if its worst case fits. `actual(answer)` says what it really cost. No answer means the worst case is counted. `keep` is room to leave for what has to follow. */
    async pay(worst, what, call, actual, keep = 0) {
      if (passed) throw new LimitReached(passed);
      if (spent + held + worst + keep > limit + 1e-9) throw new LimitReached(`stopped at the spending limit: ${what}${keep ? ' and checking what it finds' : ''} could cost up to $${(worst + keep).toFixed(2)}, and $${Math.max(0, limit - spent - held).toFixed(2)} of $${limit.toFixed(2)} was left`);
      held += worst; let cost = worst;
      try { const answer = await call(); cost = actual(answer); return answer; } catch (e) { if (e.unbilled) cost = 0; throw e; } finally { held -= worst; spent += cost; if (spent > limit + 1e-9) passed ||= `stopped: ${what} cost more than was set aside and passed the limit of $${limit.toFixed(2)} by $${(spent - limit).toFixed(2)}`; }
    },
  };
}
