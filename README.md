# Phosphor

Team chat with servers, channels, roles, custom emojis, direct messages, friends, pins, search and live updates.
A Cloudflare Worker + D1 database + one Durable Object (the live connection hub). Unlicense.

## Put it online (phosphor.radii-office.com)

1. `npx wrangler d1 create phosphor-db` and paste the `database_id` it prints into `wrangler.toml`.
2. Change `ADMINS` in `wrangler.toml` to your username (it opens the Admin tab in Settings).
3. `npm run deploy` (the tables are made by the Worker the first time it runs).
4. The `routes` entry attaches phosphor.radii-office.com; radii-office.com must be a zone in the same Cloudflare account.

## Try it on your computer

`npm run dev` then open the address it prints. Registration is limited to 8 accounts per hour per address.

## What it has

Accounts and login, servers with channels and categories, private channels (by role), announcement channels, slow mode,
roles with 17 powers, nicknames, time-outs, kick and ban, invites (links with limits and expiry), custom emojis per server
(PNG, JPEG, GIF, WebP, up to 100), reactions with custom emojis, replies, edits, deletes, pins, mentions of people, roles
and @everyone, unread and mention badges, typing and online status, direct messages and group chats, friends and blocking,
file uploads (8 MB), search, audit log, Keydown formatting in messages, desktop notifications, light and dark themes.

Not yet: voice and video, threads, bots.

## Version 3: Role Styles, events, saved messages, notes, pronouns and AutoMod

* **Role Styles** (Server settings > Roles): a role's name can be Solid, Gradient (with 12 presets and an eyedropper), Holographic or **Glossy** (the Reflection Shine look from the Poolside styles, with rounded text), each with an optional moving effect and glow, plus a role icon. A live preview shows how it will look. Stored in `roles.style` (JSON) and `roles.icon`.
* **Events** (calendar button, or the server menu): plan events, mark yourself Interested, live counts.
* **Saved messages** (star on a message, star button at the top): your private bookmarks.
* **Private notes** on every profile card, and **pronouns** on your profile.
* **AutoMod** (Server settings > AutoMod): blocked words with look-alike spellings caught too. Moderators who can manage messages are exempt. Blocks show in the audit log.
* **Copy message link** in the message menu.
* Database version 4 (it migrates itself on the first request after a deploy). New routes are in `src/api4.js`.

## Version 19: Favorites (the star in the rail)

* A star at the top of the server list opens **Favorites**: your own categories (up to 12), each holding **people, channels, threads and single messages** (up to 150 things). Make, rename and delete categories, move things between them, and open anything with one click. Messages jump to the message.
* Add things with **Add to Favorites** on a message (its star), a channel or thread (right click, or the star in the channel's top bar), a conversation (right click) or a person's profile card, or with the **+** buttons in Favorites.
* It **replaces the old Saved messages star**: saved messages were moved into a category called **Messages** when this version arrived (`MIGRATE_19` in `src/schema.js`). Routes are in `src/api13.js` (`/api/favorites`), the page is `public/favorites.js`.
* Also fixed: spamming Post (or any button) no longer repeats the action, dialogs with their own Save button no longer show the extra "unsaved changes" bar (the Save button shakes instead, and asking to leave twice throws the changes away), the whiteboard keeps ink inside the board, stays smoother with lots of ink, fits small screens, and remembers a custom color only when you press Done (each remembered color has an x to remove it).
