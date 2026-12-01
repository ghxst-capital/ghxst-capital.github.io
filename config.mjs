export const OWNER = 'nikspiks-101';
export const DATA_REPO = 'ghxst-portfolio-ledger';
export const PAGES = 'https://ghxst-capital.github.io/';
export const LOCAL = 'http://127.0.0.1:47361';
const contents =
  'https://api.github.com/repos/' + OWNER + '/' + DATA_REPO + '/contents/';
export const ENDPOINT = contents + 'ledger.json';
export const SHARING_ENDPOINT = contents + 'sharing.json';
export const VIEW_FEED =
  'https://raw.githubusercontent.com/nikspiks-101/ghxst-portfolio-views/main/portfolio.json';
