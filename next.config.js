/** @type {import('next').NextConfig} */
module.exports = {
  reactStrictMode: true,
  // Every browser gets the page's title, manifest link and icon tags inside
  // <head>, in the first HTML. Left alone, Next promises that only to the
  // crawlers on its own list: for everyone else it may stream them into
  // <body> instead (it did for phones on /login and /teams), where a phone
  // doesn't look when the site is added to its home screen. The cost is that
  // a page waits for its tags before it starts, so keep what they wait for
  // quick (app/layout.jsx: the request's address, nothing fetched).
  htmlLimitedBots: /.*/
};
