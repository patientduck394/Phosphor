// The database tables. They are made by the Worker itself the first time it runs after a deploy (ensureSchema in worker.js).
export const SCHEMA_VERSION = 35;
export const DDL = [
  // version 34: Apps (bots written in BotScript): the app, where it is installed, what it remembers, its private copies of Pally designs and its log
  "CREATE TABLE IF NOT EXISTS bots (id INTEGER PRIMARY KEY AUTOINCREMENT, owner_id INTEGER NOT NULL, user_id INTEGER NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', code TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 1, public INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, updated INTEGER NOT NULL)",
  'CREATE INDEX IF NOT EXISTS bots_owner ON bots(owner_id)',
  "CREATE TABLE IF NOT EXISTS bot_installs (bot_id INTEGER NOT NULL, server_id INTEGER NOT NULL, installed_by INTEGER NOT NULL, perms TEXT NOT NULL DEFAULT 'send,react', created INTEGER NOT NULL, PRIMARY KEY (bot_id, server_id))",
  'CREATE INDEX IF NOT EXISTS bot_installs_server ON bot_installs(server_id)',
  "CREATE TABLE IF NOT EXISTS bot_kv (bot_id INTEGER NOT NULL, server_id INTEGER NOT NULL, k TEXT NOT NULL, v TEXT NOT NULL, PRIMARY KEY (bot_id, server_id, k))",
  "CREATE TABLE IF NOT EXISTS bot_designs (id INTEGER PRIMARY KEY AUTOINCREMENT, bot_id INTEGER NOT NULL, name TEXT NOT NULL, doc TEXT NOT NULL, imgs TEXT NOT NULL DEFAULT '{}', source TEXT NOT NULL DEFAULT '', updated INTEGER NOT NULL, UNIQUE (bot_id, name))",
  "CREATE TABLE IF NOT EXISTS bot_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, bot_id INTEGER NOT NULL, server_id INTEGER NOT NULL DEFAULT 0, ts INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'info', text TEXT NOT NULL)",
  'CREATE INDEX IF NOT EXISTS bot_logs_bot ON bot_logs(bot_id, id)',
  // version 33: accounts people closed with "Archive my account": hidden like a deleted account, but kept here (as one JSON snapshot) so a site mod with the Archived accounts power can restore them
  "CREATE TABLE IF NOT EXISTS archived_accounts (id INTEGER PRIMARY KEY, username TEXT NOT NULL, display TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL, data TEXT NOT NULL)",
  // version 29: the Message Notebook (little Keydown notes that belong to a person, not a channel)
  'CREATE TABLE IF NOT EXISTS notebook (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, body TEXT NOT NULL DEFAULT \'\', pinned INTEGER NOT NULL DEFAULT 0, color TEXT NOT NULL DEFAULT \'\', created INTEGER NOT NULL, updated INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS notebook_user ON notebook(user_id, pinned, updated)',
  // version 27: channel and category permissions (per role or person, allow or deny); scope is 'channel' (ref = the channel id) or 'category' (ref = the category name)
  "CREATE TABLE IF NOT EXISTS perm_overwrites(server_id INTEGER NOT NULL, scope TEXT NOT NULL, ref TEXT NOT NULL, target_type TEXT NOT NULL, target_id INTEGER NOT NULL, allow INTEGER NOT NULL DEFAULT 0, deny INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(server_id, scope, ref, target_type, target_id))",
  // version 26: site mods that site admins appointed in the app (the MODS setting lists more, fixed ones)
  'CREATE TABLE IF NOT EXISTS site_mods(user_id INTEGER PRIMARY KEY, given_by INTEGER, created INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS user_marks (user_id INTEGER NOT NULL, kind TEXT NOT NULL, value TEXT NOT NULL, seen INTEGER NOT NULL, PRIMARY KEY (user_id, kind, value))',
  'CREATE INDEX IF NOT EXISTS user_marks_value ON user_marks(kind, value)',
  'CREATE TABLE IF NOT EXISTS site_bans (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, username TEXT NOT NULL, reason TEXT NOT NULL, by_id INTEGER, created INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS site_ban_marks (kind TEXT NOT NULL, value TEXT NOT NULL, ban_id INTEGER NOT NULL, expires INTEGER, PRIMARY KEY (kind, value, ban_id))',
  'CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)',
  'CREATE TABLE IF NOT EXISTS hits (key TEXT NOT NULL, window INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (key, window))',
  "CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE COLLATE NOCASE, display TEXT NOT NULL DEFAULT '', pw TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#ffffff', bio TEXT NOT NULL DEFAULT '', status_text TEXT NOT NULL DEFAULT '', avatar INTEGER, banner TEXT NOT NULL DEFAULT '#ffffff', created INTEGER NOT NULL, suspended INTEGER NOT NULL DEFAULT 0)",
  'CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created INTEGER NOT NULL, expires INTEGER, ua TEXT)',
  'CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)',
  // pictures and files, cut into pieces (base64 text) so every row stays small
  'CREATE TABLE IF NOT EXISTS blobs (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, mime TEXT NOT NULL, name TEXT NOT NULL DEFAULT \'\', size INTEGER NOT NULL, owner INTEGER NOT NULL, created INTEGER NOT NULL, ready INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS blob_chunks (blob_id INTEGER NOT NULL, idx INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (blob_id, idx))',
  "CREATE TABLE IF NOT EXISTS servers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, icon INTEGER, owner_id INTEGER NOT NULL, description TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '#ff9b3d', created INTEGER NOT NULL, system_channel INTEGER)",
  "CREATE TABLE IF NOT EXISTS members (server_id INTEGER NOT NULL, user_id INTEGER NOT NULL, nick TEXT NOT NULL DEFAULT '', joined INTEGER NOT NULL, timeout_until INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (server_id, user_id))",
  'CREATE INDEX IF NOT EXISTS members_user ON members(user_id)',
  "CREATE TABLE IF NOT EXISTS roles (id INTEGER PRIMARY KEY AUTOINCREMENT, server_id INTEGER NOT NULL, name TEXT NOT NULL, color TEXT NOT NULL DEFAULT '', perms INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0, hoist INTEGER NOT NULL DEFAULT 0, mentionable INTEGER NOT NULL DEFAULT 0, is_default INTEGER NOT NULL DEFAULT 0)",
  'CREATE INDEX IF NOT EXISTS roles_server ON roles(server_id)',
  'CREATE TABLE IF NOT EXISTS member_roles (server_id INTEGER NOT NULL, user_id INTEGER NOT NULL, role_id INTEGER NOT NULL, PRIMARY KEY (server_id, user_id, role_id))',
  'CREATE INDEX IF NOT EXISTS member_roles_role ON member_roles(role_id)',
  // a channel of a server, or (server_id NULL) a direct message between people
  "CREATE TABLE IF NOT EXISTS channels (id INTEGER PRIMARY KEY AUTOINCREMENT, server_id INTEGER, type TEXT NOT NULL DEFAULT 'text', name TEXT NOT NULL DEFAULT '', topic TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL DEFAULT 0, slowmode INTEGER NOT NULL DEFAULT 0, roles TEXT, pair TEXT UNIQUE, owner_id INTEGER, created INTEGER NOT NULL, last_message INTEGER NOT NULL DEFAULT 0)",
  'CREATE INDEX IF NOT EXISTS channels_server ON channels(server_id, position)',
  'CREATE TABLE IF NOT EXISTS dm_members (channel_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY (channel_id, user_id))',
  'CREATE INDEX IF NOT EXISTS dm_members_user ON dm_members(user_id)',
  "CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY AUTOINCREMENT, channel_id INTEGER NOT NULL, author_id INTEGER NOT NULL, content TEXT NOT NULL DEFAULT '', reply_to INTEGER, created INTEGER NOT NULL, edited INTEGER NOT NULL DEFAULT 0, pinned INTEGER NOT NULL DEFAULT 0, kind TEXT NOT NULL DEFAULT 'msg', mentions TEXT NOT NULL DEFAULT '')",
  'CREATE INDEX IF NOT EXISTS messages_channel ON messages(channel_id, id)',
  'CREATE TABLE IF NOT EXISTS live_files (slug TEXT PRIMARY KEY, secret TEXT NOT NULL, name TEXT NOT NULL, content TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1, src_blob INTEGER, owner_id INTEGER NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS live_files_blob ON live_files(src_blob)',
  'CREATE TABLE IF NOT EXISTS live_revs (slug TEXT NOT NULL, rev INTEGER NOT NULL, content TEXT NOT NULL, by TEXT NOT NULL DEFAULT \'\', created INTEGER NOT NULL, PRIMARY KEY (slug, rev))',
  'CREATE INDEX IF NOT EXISTS messages_author ON messages(author_id)',
  'CREATE TABLE IF NOT EXISTS msg_files (message_id INTEGER NOT NULL, blob_id INTEGER NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, PRIMARY KEY (message_id, blob_id))',
  'CREATE TABLE IF NOT EXISTS reactions (message_id INTEGER NOT NULL, user_id INTEGER NOT NULL, emoji TEXT NOT NULL, PRIMARY KEY (message_id, user_id, emoji))',
  'CREATE INDEX IF NOT EXISTS reactions_message ON reactions(message_id)',
  'CREATE TABLE IF NOT EXISTS emojis (id INTEGER PRIMARY KEY AUTOINCREMENT, server_id INTEGER NOT NULL, name TEXT NOT NULL COLLATE NOCASE, blob_id INTEGER NOT NULL, animated INTEGER NOT NULL DEFAULT 0, creator_id INTEGER NOT NULL, created INTEGER NOT NULL, UNIQUE (server_id, name))',
  'CREATE INDEX IF NOT EXISTS emojis_server ON emojis(server_id)',
  'CREATE TABLE IF NOT EXISTS invites (code TEXT PRIMARY KEY, server_id INTEGER NOT NULL, creator_id INTEGER NOT NULL, uses INTEGER NOT NULL DEFAULT 0, max_uses INTEGER NOT NULL DEFAULT 0, expires INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS invites_server ON invites(server_id)',
  "CREATE TABLE IF NOT EXISTS bans (server_id INTEGER NOT NULL, user_id INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '', by_id INTEGER NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (server_id, user_id))",
  "CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, server_id INTEGER NOT NULL, actor_id INTEGER NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL)",
  'CREATE INDEX IF NOT EXISTS audit_server ON audit(server_id, id)',
  'CREATE TABLE IF NOT EXISTS reads (user_id INTEGER NOT NULL, channel_id INTEGER NOT NULL, last_id INTEGER NOT NULL DEFAULT 0, mentions INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (user_id, channel_id))',
  'CREATE TABLE IF NOT EXISTS friends (user_id INTEGER NOT NULL, other_id INTEGER NOT NULL, state TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (user_id, other_id))',
  'CREATE INDEX IF NOT EXISTS friends_other ON friends(other_id)',
  'CREATE TABLE IF NOT EXISTS settings (user_id INTEGER NOT NULL, k TEXT NOT NULL, v TEXT NOT NULL, PRIMARY KEY (user_id, k))',
  'CREATE TABLE IF NOT EXISTS muted (user_id INTEGER NOT NULL, kind TEXT NOT NULL, target_id INTEGER NOT NULL, PRIMARY KEY (user_id, kind, target_id))',
  // version 2: voice channels, threads, polls, webhooks
  'CREATE TABLE IF NOT EXISTS voice_states (user_id INTEGER PRIMARY KEY, channel_id INTEGER NOT NULL, server_id INTEGER NOT NULL, muted INTEGER NOT NULL DEFAULT 0, deaf INTEGER NOT NULL DEFAULT 0, joined INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS voice_channel ON voice_states(channel_id)',
  'CREATE TABLE IF NOT EXISTS polls (message_id INTEGER PRIMARY KEY, question TEXT NOT NULL, multi INTEGER NOT NULL DEFAULT 0, ends INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS poll_options (message_id INTEGER NOT NULL, idx INTEGER NOT NULL, label TEXT NOT NULL, PRIMARY KEY (message_id, idx))',
  'CREATE TABLE IF NOT EXISTS poll_votes (message_id INTEGER NOT NULL, user_id INTEGER NOT NULL, idx INTEGER NOT NULL, PRIMARY KEY (message_id, user_id, idx))',
  'CREATE TABLE IF NOT EXISTS webhooks (id INTEGER PRIMARY KEY AUTOINCREMENT, server_id INTEGER NOT NULL, channel_id INTEGER NOT NULL, name TEXT NOT NULL, token TEXT NOT NULL, bot_user_id INTEGER NOT NULL, creator_id INTEGER NOT NULL, created INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS webhooks_channel ON webhooks(channel_id)',
  // version 4: private notes about people, saved messages, server events and AutoMod
  "CREATE TABLE IF NOT EXISTS user_notes (user_id INTEGER NOT NULL, target_id INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', PRIMARY KEY (user_id, target_id))",
  'CREATE TABLE IF NOT EXISTS saved (user_id INTEGER NOT NULL, message_id INTEGER NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (user_id, message_id))',
  "CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, server_id INTEGER NOT NULL, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '', starts INTEGER NOT NULL, ends INTEGER NOT NULL DEFAULT 0, creator_id INTEGER NOT NULL, created INTEGER NOT NULL)",
  'CREATE INDEX IF NOT EXISTS events_server ON events(server_id, starts)',
  'CREATE TABLE IF NOT EXISTS event_interest (event_id INTEGER NOT NULL, user_id INTEGER NOT NULL, PRIMARY KEY (event_id, user_id))',
  // version 8: Stickies on voice channels, and Discover (shared themes, emojis, stickers and GIFs)
  "CREATE TABLE IF NOT EXISTS stickies (id INTEGER PRIMARY KEY AUTOINCREMENT, channel_id INTEGER NOT NULL, kind TEXT NOT NULL DEFAULT 'note', text TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT 'yellow', x INTEGER NOT NULL DEFAULT 100, y INTEGER NOT NULL DEFAULT 100, rot INTEGER NOT NULL DEFAULT 0, author_id INTEGER NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL)",
  'CREATE INDEX IF NOT EXISTS stickies_channel ON stickies(channel_id)',
  "CREATE TABLE IF NOT EXISTS discover (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, owner_id INTEGER NOT NULL, name TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '', blob_id INTEGER, data TEXT NOT NULL DEFAULT '', license TEXT NOT NULL DEFAULT '', credit TEXT NOT NULL DEFAULT '', public INTEGER NOT NULL DEFAULT 1, uses INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)",
  'CREATE INDEX IF NOT EXISTS discover_kind ON discover(kind, public, created)',
  'CREATE TABLE IF NOT EXISTS library (user_id INTEGER NOT NULL, item_id INTEGER NOT NULL, created INTEGER NOT NULL, PRIMARY KEY (user_id, item_id))',
  // version 12: the server Soundboard
  "CREATE TABLE IF NOT EXISTS sounds (id INTEGER PRIMARY KEY AUTOINCREMENT, server_id INTEGER NOT NULL, name TEXT NOT NULL, emoji TEXT NOT NULL DEFAULT '', blob_id INTEGER NOT NULL, owner_id INTEGER NOT NULL, created INTEGER NOT NULL)",
  'CREATE INDEX IF NOT EXISTS sounds_server ON sounds(server_id)',
  // version 9: reports, warnings and the admin log
  "CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY AUTOINCREMENT, reporter_id INTEGER NOT NULL, kind TEXT NOT NULL, target_id INTEGER NOT NULL, target_user_id INTEGER, server_id INTEGER, channel_id INTEGER, snapshot TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', resolver_id INTEGER, resolution TEXT NOT NULL DEFAULT '', resolved INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)",
  'CREATE INDEX IF NOT EXISTS reports_status ON reports(status, created)',
  'CREATE INDEX IF NOT EXISTS reports_server ON reports(server_id, status)',
  "CREATE TABLE IF NOT EXISTS warnings (id INTEGER PRIMARY KEY AUTOINCREMENT, server_id INTEGER NOT NULL, user_id INTEGER NOT NULL, mod_id INTEGER NOT NULL, reason TEXT NOT NULL, created INTEGER NOT NULL)",
  'CREATE INDEX IF NOT EXISTS warnings_user ON warnings(server_id, user_id)',
  "CREATE TABLE IF NOT EXISTS admin_log (id INTEGER PRIMARY KEY AUTOINCREMENT, admin_id INTEGER NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL DEFAULT '', detail TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL)",  // version 19: Favorites (your own categories holding people, channels, threads and messages)
  'CREATE TABLE IF NOT EXISTS fav_cats (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, name TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS fav_cats_user ON fav_cats(user_id, position)',
  'CREATE TABLE IF NOT EXISTS avatar_pics (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, blob_id INTEGER NOT NULL, created INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS avatar_pics_user ON avatar_pics(user_id, id)',
  'CREATE TABLE IF NOT EXISTS pick_cfg (server_id INTEGER PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1, title TEXT NOT NULL DEFAULT \'\')',
  "CREATE TABLE IF NOT EXISTS pick_q (id INTEGER PRIMARY KEY AUTOINCREMENT, server_id INTEGER NOT NULL, title TEXT NOT NULL, descr TEXT NOT NULL DEFAULT '', multi INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0)",
  'CREATE INDEX IF NOT EXISTS pick_q_server ON pick_q(server_id, position)',
  "CREATE TABLE IF NOT EXISTS pick_a (id INTEGER PRIMARY KEY AUTOINCREMENT, q_id INTEGER NOT NULL, label TEXT NOT NULL, emoji TEXT NOT NULL DEFAULT '', role_id INTEGER NOT NULL, position INTEGER NOT NULL DEFAULT 0)",
  'CREATE INDEX IF NOT EXISTS pick_a_q ON pick_a(q_id, position)',
  "CREATE TABLE IF NOT EXISTS post_tags (id INTEGER PRIMARY KEY AUTOINCREMENT, channel_id INTEGER NOT NULL, name TEXT NOT NULL, color TEXT NOT NULL DEFAULT '#22c55e', position INTEGER NOT NULL DEFAULT 0, filter_only INTEGER NOT NULL DEFAULT 0)",
  'CREATE INDEX IF NOT EXISTS post_tags_ch ON post_tags(channel_id, position)',
  'CREATE TABLE IF NOT EXISTS post_tag_links (thread_id INTEGER NOT NULL, tag_id INTEGER NOT NULL, PRIMARY KEY (thread_id, tag_id))',
  'CREATE INDEX IF NOT EXISTS post_tag_links_tag ON post_tag_links(tag_id)',
  'CREATE TABLE IF NOT EXISTS post_tag_cfg (channel_id INTEGER PRIMARY KEY, mod_only INTEGER NOT NULL DEFAULT 0)',
  'CREATE TABLE IF NOT EXISTS favs (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, cat_id INTEGER NOT NULL, kind TEXT NOT NULL, target_id INTEGER NOT NULL, position INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS favs_user ON favs(user_id, cat_id, position)',
  'CREATE INDEX IF NOT EXISTS favs_target ON favs(kind, target_id)',
];
// run once when upgrading to version 2 (a "duplicate column" error just means it was already done)
export const MIGRATE_2 = [
  'ALTER TABLE channels ADD COLUMN parent_id INTEGER',
  'ALTER TABLE channels ADD COLUMN starter_id INTEGER',
  'ALTER TABLE users ADD COLUMN bot INTEGER NOT NULL DEFAULT 0',
  // everyone roles made before voice existed get the Connect power
  'UPDATE roles SET perms = perms | 131072 WHERE is_default=1',
];

// run once when upgrading to version 3: role styles (gradients, animation, glow) and role icons
export const MIGRATE_3 = [
  "ALTER TABLE roles ADD COLUMN style TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE roles ADD COLUMN icon TEXT NOT NULL DEFAULT ''",
];

// run once when upgrading to version 4: pronouns on profiles and the AutoMod word list of a server
export const MIGRATE_4 = [
  "ALTER TABLE users ADD COLUMN pronouns TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE servers ADD COLUMN automod TEXT NOT NULL DEFAULT ''",
];

// run once when upgrading to version 5: the old turquoise default color becomes the orange default
export const MIGRATE_6 = [
  "ALTER TABLE messages ADD COLUMN splash TEXT NOT NULL DEFAULT ''",
];
export const MIGRATE_5 = [
  "UPDATE users SET color='#ff9b3d' WHERE lower(color)='#34d399'",
  "UPDATE servers SET color='#ff9b3d' WHERE lower(color)='#34d399'",
];

// run once when upgrading to version 8: servers can be listed in Discover
export const MIGRATE_8 = [
  'ALTER TABLE servers ADD COLUMN discoverable INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE servers ADD COLUMN tags TEXT NOT NULL DEFAULT ''",
];

// run once when upgrading to version 19: the old Saved messages star is gone, so every saved message moves into a Favorites category called Messages
export const MIGRATE_19 = [
  "INSERT INTO fav_cats(user_id,name,position,created) SELECT DISTINCT user_id,'Messages',0,CAST(strftime('%s','now') AS INTEGER)*1000 FROM saved",
  "INSERT INTO favs(user_id,cat_id,kind,target_id,position,created) SELECT s.user_id, c.id, 'message', s.message_id, 0, s.created FROM saved s JOIN fav_cats c ON c.user_id=s.user_id AND c.name='Messages'",
];

// run once when upgrading to version 18: poll types (choice, yesno, stars) and how many stars a rating poll has
export const MIGRATE_18 = [
  "ALTER TABLE polls ADD COLUMN kind TEXT NOT NULL DEFAULT 'choice'",
  'ALTER TABLE polls ADD COLUMN stars INTEGER NOT NULL DEFAULT 5',
];

// run once when upgrading to version 17: ink drawn straight on whiteboard channels
export const MIGRATE_17 = [
  'CREATE TABLE IF NOT EXISTS board_strokes (id INTEGER PRIMARY KEY AUTOINCREMENT, channel_id INTEGER NOT NULL, author_id INTEGER NOT NULL, t TEXT NOT NULL, c TEXT NOT NULL, w REAL NOT NULL, d TEXT NOT NULL, created INTEGER NOT NULL DEFAULT 0)',
  'CREATE INDEX IF NOT EXISTS board_strokes_channel ON board_strokes(channel_id)',
];

// run once when upgrading to version 16: profile badges (Verified, Site Admin and more), given out by the site admins
export const MIGRATE_16 = [
  'CREATE TABLE IF NOT EXISTS user_badges(user_id INTEGER NOT NULL, badge TEXT NOT NULL, given_by INTEGER, created INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(user_id, badge))',
];

// run once when upgrading to version 15: the Whiteboard revamp. A board is a big fixed-size world (small, medium or large) and items sit at pixel positions in it;
// items can be pinned and have their own size. Old positions were thousandths of the board, so they are stretched onto the medium world (4000 x 2500).
export const MIGRATE_15 = [
  "ALTER TABLE channels ADD COLUMN board_size TEXT NOT NULL DEFAULT 'medium'",
  'ALTER TABLE stickies ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE stickies ADD COLUMN w INTEGER',
  'ALTER TABLE stickies ADD COLUMN h INTEGER',
  'UPDATE stickies SET x = CAST(x * 4.0 AS INTEGER), y = CAST(y * 2.5 AS INTEGER)',
];

// run once when upgrading to version 14: server banners (a picture across the top of the server)
export const MIGRATE_14 = [
  'ALTER TABLE servers ADD COLUMN banner INTEGER',
];

// run once when upgrading to version 13: the Bypass AutoMod permission. Roles that were skipping AutoMod before (Administrator or Manage messages) get it, so nothing changes until someone unticks it
export const MIGRATE_13 = [
  'UPDATE roles SET perms = perms | 1048576 WHERE (perms & 1) != 0 OR (perms & 16) != 0',
];

// run once when upgrading to version 11: private channels can also be shared with chosen people (a JSON list of user ids)
export const MIGRATE_11 = [
  'ALTER TABLE channels ADD COLUMN users TEXT',
];

// run once when upgrading to version 10: the Splash permission (everyone starts with it, as splashes were open to all before)
export const MIGRATE_10 = [
  'UPDATE roles SET perms = perms | 524288 WHERE is_default=1',
];

// run once when upgrading to version 9: why an account is suspended, a site-wide hide for servers, and locked channels
export const MIGRATE_9 = [
  "ALTER TABLE users ADD COLUMN suspend_reason TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE servers ADD COLUMN admin_hidden INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE channels ADD COLUMN locked INTEGER NOT NULL DEFAULT 0',
];

// run once when upgrading to version 30: a tag can be "filter only" (posts wearing it are hidden from All and only show when that tag is picked)
export const MIGRATE_30 = [
  'ALTER TABLE post_tags ADD COLUMN filter_only INTEGER NOT NULL DEFAULT 0',
];

// run once when upgrading to version 28: every theme (the ones shared before this too) is CC0, public domain, because a look belongs to everybody
export const MIGRATE_28 = [
  "UPDATE discover SET license='CC0', credit='' WHERE kind='theme'",
];

// run once when upgrading to version 25: a channel can have its own icon (an emoji, or v:name for one of the Vadivam icons)
export const MIGRATE_25 = [
  "ALTER TABLE channels ADD COLUMN icon TEXT NOT NULL DEFAULT ''",
];

// run once when upgrading to version 23: bans (the account is marked banned; the ban list and the device marks are new tables above)
export const MIGRATE_23 = [
  'ALTER TABLE users ADD COLUMN banned INTEGER NOT NULL DEFAULT 0',
];

// run once when upgrading to version 31: Server Tags (a short tag and icon a server hands out), statuses that run out, suspensions that run out,
// what a site mod may do (a bit list), and who invited a member
export const MIGRATE_31 = [
  "ALTER TABLE servers ADD COLUMN tag TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE servers ADD COLUMN tag_icon TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE users ADD COLUMN tag_server INTEGER',
  'ALTER TABLE users ADD COLUMN status_until INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE users ADD COLUMN suspend_until INTEGER NOT NULL DEFAULT 0',
  'ALTER TABLE site_mods ADD COLUMN perms INTEGER NOT NULL DEFAULT -1',
  'ALTER TABLE members ADD COLUMN invited_by INTEGER',
  'ALTER TABLE members ADD COLUMN added_by INTEGER',
];

// run once when upgrading to version 32: an email address for each account (new accounts need one, founders may skip it; nobody else can see it except site admins)
export const MIGRATE_32 = [
  "ALTER TABLE users ADD COLUMN email TEXT NOT NULL DEFAULT ''",
  "CREATE UNIQUE INDEX IF NOT EXISTS users_email ON users(lower(email)) WHERE email != ''",
];

// Optional color for a server's wearable tag. Empty keeps the theme default.
export const MIGRATE_35 = [
  "ALTER TABLE servers ADD COLUMN tag_color TEXT NOT NULL DEFAULT ''",
];
