# Ghxst Capital Management

A GitHub Pages portfolio tracker for cash transfers, valuations and contributor ownership. The static site lives in `site/`. Its separate private GitHub data repository stores the ledger, with a revision for each change.

## Open the portfolio

The dashboard is at [ghxst-capital.github.io](https://ghxst-capital.github.io/). The private ledger is stored in `nikspiks-101/ghxst-portfolio-ledger`.

Use **Open on this Mac** on the hosted site to pair with the local connection. The Mac opens the GitHub Pages dashboard in a full-window frame and passes ledger requests over a browser message channel. The Mac session credential stays on the local origin. The connection binds to loopback and uses its authenticated GitHub CLI to read or update the single ledger file. Its local dashboard is available at <http://127.0.0.1:47361/local>.

On another device, choose **Connect with GitHub** and use a fine-grained personal access token limited to the private ledger repository with Contents read and write permission. The tab holds the token in memory and sends it directly to the GitHub API. People listed as contributors are accounting records. Recording a contributor grants no access to the website or repository.

## Recording activity

Choose **Add deposit**, select a contributor or choose **New contributor**, and enter the transfer and the total brokerage balance immediately after it. **Record value** saves a valuation without a cash flow. To correct a record, select its entry name in Activity. Entries on the same date retain their recording order. A newly entered historical item follows existing entries on its date.

The first contribution establishes 100 fund units. Later contributions buy units at the pre-transfer unit price. Withdrawals redeem units at that price. Each investor's value is their units multiplied by the current unit price. Displayed cents are allocated so investor balances add to the account total. Investment P&L equals account value less net contributions. The change since the preceding recorded date removes all intervening external cash flows. The chart uses the last observation of each recorded date. Valuations are manual.

## Maintenance

The Mac connection requires Node.js, Python 3 and GitHub CLI signed in as the owner in `site/config.mjs`. Run `python3 scripts/install_mac.py`, optionally supplying `--gh-config DIRECTORY`, after changing the installed app. The installer places its runtime files under Application Support and starts a per-user launch agent.

Run `node --test tests/*.test.mjs` for accounting checks. To publish the static site, push the project branch, then run `git subtree push --prefix site origin gh-pages`. Pages serves the root of that branch. Keep portfolio data, workbook files, credentials and local verification artifacts out of both public branches.
