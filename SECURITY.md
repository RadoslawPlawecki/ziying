# Security

Ziying runs on your own computer and keeps everything there. It has no account and no password, and asks the internet for nothing but the
downloads of `ziying setup`, which you confirm.

## What the app protects against

- **Other computers.** The server listens on `127.0.0.1` only, so nothing on your network can reach it.
- **Websites you have open.** The server answers under its own address only. It refuses changes that come from another page, and another page
  can't read your data.
- **Files you import, upload or restore.** Their paths can't leave the data folder, only recordings and pictures of known kinds are accepted,
  and their size has a limit. Before an import changes anything, the app makes a backup.
- **Scripts from elsewhere.** The page runs only the app's own scripts, and loads nothing from other servers.

## What it does not protect against

- **Other programs on your computer.** Whatever runs under your user account can read the data folder, and can use the app while it runs.
- **Someone who has your computer or a copy of your files.** The database, the recordings and the backups are not encrypted. Turn on the disk
  encryption of your system (BitLocker, FileVault or LUKS), and keep copies of backups in a safe place.
- **Old backups.** What you delete is removed from the database and from new backups. Backups made earlier, by version 0.10.0 or before, may
  still hold it.

## Supported versions

Only the newest release gets security fixes.

## Reporting a problem

Please don't open a public issue. Use **Report a vulnerability** on the repository's **Security** tab: GitHub then shows the report to nobody
but the maintainer. Describe it with made-up content, never with your own data.
