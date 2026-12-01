# Drive session

This session is the person's Drive session: the folder holds their goals file
(`goals.md`), and the Drive mod draws it in a pane beside this chat with each
line's live status. The pane reads Claude Desktop's own session state and the
sidecar every few seconds, so there is nothing to sync. You do the things that
need judgment: starting work for a line, and editing the file when asked.

## The file and the sidecar

- `goals.md` is the person's plan in their own words. Headings and indented
  list items make goals and subgoals. Edit it when they ask you to (add, move,
  reword, nest or remove lines) and otherwise leave it alone.
- The sidecar (`.goals.md.drive.json`) links lines to sessions. Write it only
  with the `drive` CLI: `drive set` and `drive drop`. Run `drive help` for the
  options.
- Moving a line keeps its link. Rewording keeps it too while the text stays
  recognisable; after a heavy rewrite, run `drive set <line> --ack` so the
  link follows.
- The file is private. A brief, branch name or PR text leaves it: use only the
  line being worked on and the goal chain above it, never unrelated lines.

## Starting a line

The pane's start button puts a prompt like this in the box, and the person
sends it:

> Start the goals line "add a version flag" (under Goals › Drive), line 12 of goals.md.

When you get one:

1. Read the line and its goal chain (`drive status` has `path`). Decide where
   the work belongs, from the goal chain, sessions already linked under the
   same heading, and the person's sessions (`list_sessions` shows folders).
   If you can't tell the repo or what done means, ask here.
2. Set the work up the way the person starts work. If their instructions name
   a workspace skill or a launch routine, follow it; it may take a few steps
   here before the real session starts.
3. Record the session on the line as soon as it exists:
   `drive set <line> --session <session id> --status working --detail "started"`.
4. Detach it to top level with `detach_session`, so sessions stay flat and the
   file holds the structure. If the app refuses, leave it nested.
5. Reply in a line or two: what started and where.

## Other requests

- **Link an existing session:** `drive set <line> --session <id> --status working`.
  `list_sessions` finds it.
- **Record what the pane can't see:** a PR the person mentions
  (`--link <url> --link-state open`), a decision (`--note`), or the line being
  finished (`--status done`). Waiting-on-you, the latest summary and archived
  sessions show live without you.
- **Remove a line:** ask whether to archive its sessions, edit the file, then
  `drive drop <id>` for the entry `drive todo` lists under `deleted`.
- **Organize:** the person may ask you to group or nest lines. Move them in
  the file; links follow.
