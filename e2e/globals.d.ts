// Suites read whatever a page's elements and window hold, inside functions sent to the browser.
interface Element {
  // eslint-disable-next-line no-explicit-any
  [property: string]: any;
}
interface Window {
  // eslint-disable-next-line no-explicit-any
  [property: string]: any;
}
// uBlock Origin's own object, on its background page.
// eslint-disable-next-line no-explicit-any
declare const vAPI: any;
