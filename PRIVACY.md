# Privacy policy

Unhooked has no account, no server and no analytics. Its developer receives nothing from it: no usage data, no crash reports, no settings, no history.

## What stays in your browser

Everything Unhooked keeps is in your browser's own extension storage on this computer. It isn't synced, uploaded or shared.

- **Your settings:** which controls are on for each site, the wand's removals, the shortcut and the layout options.
- **Your time**, while **Count my time** is on:
  - which sites you used, and for how long, by the hour and by visit;
  - each site's icon, kept as a picture so showing it never asks the site for it;
  - only if you turn on **Count channels and posts**, which is off until you do: time per channel, streamer, community or account on YouTube, Twitch, X, Reddit, TikTok, Instagram, Threads and LinkedIn (its handle, the name its page shows, and its picture), and on X how many posts from each account were on your screen, by the day.
- **Twitch's link log:** the last 25 links seen in chat, while the log is on.

Unhooked never records the videos you watch, the posts you read or the pages you visit within a site. It records nothing from private windows, and nothing about sites you leave out. History older than 400 days is deleted.

You can see all of it on the time page. **Forget and stop counting** removes one site's history, including its channels and accounts. **Erase everything** removes all of it. Removing the extension removes everything it kept.

**Move settings** exports your settings to a file you save. It never includes your time history.

## What reaches the network

Two features talk to anything outside your browser.

**Channel pictures**, only while **Count channels and posts** is on. When you're on a YouTube channel, video or Short, a Twitch stream, or X posts, Unhooked fetches that channel's or account's picture once, from the site's own image server (yt3.ggpht.com, yt3.googleusercontent.com, pbs.twimg.com or static-cdn.jtvnw.net), and keeps it as a picture. It's the same picture the page you're on has just shown you, fetched without your cookies or the page's address, and fetched again at most every two weeks. Nothing from a private window or a site you left out. No other address is ever fetched for this.

**Twitch link pills**, while they're on. To show what a link in chat is, Unhooked looks it up:

- oEmbed endpoints on youtube.com, reddit.com, vimeo.com, open.spotify.com and publish.x.com;
- X's embed service on cdn.syndication.twimg.com, the GitHub API, and pages on x.com, github.com, imgur.com and lakebed.app;
- the pictures those answers name, from wherever they're kept: i.ytimg.com and pbs.twimg.com for YouTube and X, and otherwise the image servers of Reddit, GitHub, Vimeo, Spotify and Imgur, or the address a linked page gives for its picture (never one on your own network); and each link's site icon from icons.duckduckgo.com, which gets the link's domain and nothing else;
- when you play a preview, youtube-nocookie.com's player or a video from video.twimg.com;
- if you allow previews of any link: the linked page itself, when you point at it.

The lookups are made without your cookies or accounts, and say nothing about you beyond the link and the address any web request comes from. The pictures, icons and players load into the Twitch page the way any picture on a page does. Turn pills off to stop all of it.

Film mode can take a picture of a tab. The picture is made in your browser and saved or copied only where you choose.

The extension's own pages (the popup, the time page with its pictures, Move settings and the rest) can't reach the network at all: each one sets a content security policy that only allows the extension's own files.

## Permissions

Every permission and what it's for is listed in the [README](README.md#privacy-and-permissions). Access to sites beyond the supported ones is only requested when you use a feature that needs it.

## Changes

Changes to this policy are made in this file, and its history on GitHub shows each one.
