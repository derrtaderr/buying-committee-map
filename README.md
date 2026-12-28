# buying-committee-map

You have one contact at a company and a deal that needs five people to say yes. Type in the company and what you sell, and you get an org chart of who those people probably are, with a source for every name.

![The chart for a made-up company. It shows who likely signs, decides, runs it, uses it and can stop it.](docs/chart.png)

Each person gets a likely part in the deal: **decides, signs, runs it, uses it or can stop it.** If a part can't be filled, the chart leaves it open and gives you the question to ask your contact.

It runs on your computer with your own keys. It has no dependencies and needs Node 20 or newer.

## Try it, no keys needed

```
git clone https://github.com/derrtaderr/buying-committee-map && cd buying-committee-map
node bin/buying-committee-map.mjs demo
```

This maps a made-up company from saved pages and opens the chart in your browser:

<!-- demo:start -->
```text
Copperline Logistics: 6 people
Who buys it: Sales (from the words in config/title-rules.json)

  Runs it      Priyanka Dufresne, Director of Sales Operations (likely)
  Decides      Renata Solberg, VP of Sales (likely)
  Uses it      Callum Reyes-Ito, Regional Sales Manager (likely)
  Can stop it  Oskar Nwachukwu, Head of Information Security (likely)
  Signs        Theo Brandvold, Chief Financial Officer (likely)
```
<!-- demo:end -->

## Map a real company

```
export ANTHROPIC_API_KEY=...
node bin/buying-committee-map.mjs map "Acme" --domain acme.com \
  --selling "software that helps sales reps research accounts" --live --max-cost 2
node bin/buying-committee-map.mjs open acme.account.json
```

In our test, each run that finished cost $0.42 to $0.64. `--max-cost` is required, and the run stops before a call that could pass it. Set it to about $2, because room for the worst case is held back before each call.

Leadership pages list the executives and leave out the people who would run your product day to day. Add `--apollo` with an `APOLLO_API_KEY` to find those. It searches by job title, which is free, then opens up to 11 full records per company at one Apollo credit each.

## How a name gets on the chart

1. **It reads public pages.** That means the company's own site, press releases, filings and news. It never logs in to LinkedIn or any other site.
2. **One model finds people, and has to quote the page.** Code checks that the quote is really there and holds the name and the title, and that the page puts them at this company.
3. **A second model checks the same pages** without seeing the first answer. If it reads a different title or employer, the person is left out.
4. **People who left are caught.** A page saying they moved on marks them as left. If the only source is over a year old, they're marked "Needs a check" and get a part only when no current person covers it.
5. **Parts come from job titles,** using rules you can edit in `config/title-rules.json`. The models only choose which departments would buy what you sell.

A person found through Apollo skips steps 2 and 3. Their record has to show a current job at the company.

"Left out" on the chart lists each name that didn't make it, and why.

## Make it yours

Drag someone onto their manager, change a part, add a person, write a note, or mark a part confirmed with who told you and when. Your edits stay when you run the research again, and "What changed" shows who is new, who left and who has a new title.

Solid lines come from a source or from you. Dotted lines are guesses from job titles. You can save the chart as an image or a CSV.

"Find email" runs [verified-email-finder](https://github.com/derrtaderr/verified-email-finder), if you have it installed.

## How well it works

We ran it on 10 public software companies, with the right answers written down first from their leadership pages. It got **90 of 91 titles right.**

Those runs also turned up bugs, which we fixed and then reran on some of the same companies. Expect a company it has never seen to go a little worse.

`node bin/buying-committee-map.mjs eval` checks nine rules on 30 made-up companies. They include two people with one name, a parent company, someone who left, and a page that tries to give the tool instructions.

## What it can't do

- **Parts are guesses.** A title can't tell you who really holds the budget. Confirm it with your contact.
- **It needs public pages.** A small private company with no team page will give you a short list.
- **Apollo can be out of date.** Look someone up before you message them.
- **A false page can fool it.** If a public page wrongly says someone left, the chart will say so too, with the link so you can judge.

The full design is in [SPEC.md](SPEC.md). MIT license.
