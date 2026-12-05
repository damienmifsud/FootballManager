/** @type {import('next').NextConfig} */
module.exports = {
  reactStrictMode: true,
  // Every browser gets the page's title, manifest link and icon tags inside
  // <head>, in the first HTML. Left alone, Next sends them there only to the
  // crawlers on its own list and streams them into <body> for everyone else,
  // where a phone doesn't look when the site is added to its home screen
  // (app/layout.jsx; nothing those tags wait for is slow).
  htmlLimitedBots: /.*/
};
