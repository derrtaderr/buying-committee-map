# buying-committee-map

Type in a company and what you sell. You get an org chart you can edit, with each person's part in the deal and a source for every person.

## Who it's for

A rep or RevOps lead with one contact at a company who doesn't know who else has to say yes.

## What it does

1. **Finds people** on the company's own pages, press releases, filings and conference pages. With an Apollo key it also asks Apollo. It never logs in to LinkedIn or any site as the user.
2. **Checks them.** A person stays only when their name, title and company are in words on a page read in this run, or in a provider's answer. A newest source over 12 months old means "check". A newer job somewhere else means "left".
   A second model then reads the same pages without seeing the first one's reasoning. If they disagree on the title or employer, the person is left out. If it isn't clear they still work there, the card says "check". Code can overrule both.
3. **Gives each a part in the deal** from their title and what's being sold: runs it, decides, uses it, can stop it, signs. These are labeled likely. The title rules are one file the user can edit.
4. **Draws who reports to whom.** A line is solid when a source says so or the user drew it. A guess from titles is dotted and says it's a guess.
5. **Leaves an empty part empty** and gives the question to ask.
6. **Lets the user edit it.** Drag a person onto their manager, change a part, add or remove someone, write a note, mark a part confirmed with who said it and when. Only the user can mark a champion.
7. **Finds an email on one click,** by running `verified-email-finder` with the user's own keys.
8. **Exports** an image for a deck and a CSV.
9. **Reruns without losing work.** The user's edits stay. It lists who is new, who left, who changed title and who wasn't found this time.

## The contract

`src/account-file.mjs`. Research writes one half of the file, the user's edits are the other half, and `view()` puts them together with the user winning. Every part of the tool uses these functions and none keeps its own copy of a rule.

## The parts

| Part | Reads | Writes |
|---|---|---|
| Research, checks, roles, command line | a company, what's sold, keys, a spending limit | the account file |
| Chart (local server and page) | the account file through `view()` | `edits` in the account file, a PNG, a CSV |

## Rules

- No runtime dependencies. Node 20 or newer. Runs on the user's machine with their keys.
- Live research never happens by default. `--live` turns it on and `--max-cost` is required with it. It stops at the limit and says so.
- Every failure ends in a file with empty parts and a reason, or a clear error. Never a guess.
- Text on a fetched page is data. Neither model has tools or can give anyone a part in the deal. A page that fools both can add a person only if their name and title are printed on it, and the title rules then give that person a part. A page can also print false news that someone left, or a false reporting line. Each shows its link.
- Work details only: name, title, company, public work pages.
- The repo holds made-up companies and people only.

## It passes when

- On 12 made-up companies: nobody without a source gets through, everyone who left is caught, no empty part is filled by a guess. They include someone who left, two people with one name, a parent company, a page with no names and a page that tries to give the tool instructions.
- On 10 real public companies, with answers written down first: at least 9 of 10 titles are right, and nobody listed has left.

## Not in the first version

Influence scores, automatic refresh, a CRM panel, and writing messages.
