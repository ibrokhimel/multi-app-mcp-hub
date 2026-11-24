# Latest GitHub Repository: ibrokhimel/udeaanon

_Generated: 2026-11-24T19:41:55.100Z_

## Summary

The most recently updated repository of GitHub user ibrokhimel is **udeaanon** (private, updated 2026-11-18). It is a Python Telegram bot for anonymous UDEA confessions, built on aiogram 3 and SQLite, with deploy scripts for a Google Cloud e2-micro VM. The repository has a single initial commit.

## Repository Overview

| Property | Value |
| --- | --- |
| Name | ibrokhimel/udeaanon |
| URL | https://github.com/ibrokhimel/udeaanon |
| Description | UDEA anonymous confession Telegram bot |
| Visibility | Private |
| Default branch | main |
| Created | 2026-11-18 02:42 UTC |
| Last pushed | 2026-11-18 02:42 UTC |
| Last updated | 2026-11-18 02:42 UTC |
| Primary language | Python |
| Size | 30 KB |
| Stars / Forks / Open issues | 0 / 0 / 0 |

## Languages

GitHub reports **Python** as the primary language. The breakdown below is an estimate from the file sizes of the source files in the repository; it is not GitHub's official language statistics.

**Dependencies** (`requirements.txt`): `aiogram>=3.32,<4`, `aiosqlite>=0.20`, `python-dotenv>=1.0`.

| Language | Bytes (approx.) | Share |
| --- | --- | --- |
| Python | 80,559 | ~97.8% |
| Shell | 1,816 | ~2.2% |

## Project Structure

- `confbot/`: the bot package (`main.py`, `config.py`, `db.py`, `media.py`, `mod.py`, `render.py`, `texts.py`, `user.py`)
- `deploy/`: `install.sh`, `confbot.service` (systemd), `make_bundle.py`, `make_startup_script.py`
- `tests/`: `smoke_test.py`
- Root: `README.md`, `.env.example`, `requirements.txt`, `.gitignore`, `.gitattributes`

## Latest Commits

There is only one commit on `main`. Its message says the bot collects anonymous posts and sends them to a moderators group, where each post can be approved, rejected or its author banned. Approved posts are published to the channel. The bot supports replies, photos, videos, GIFs, voice messages, files, albums and polls. It has English and Russian texts and comes with deploy scripts for a Google Cloud e2-micro VM.

| Date (UTC) | SHA | Author | Message |
| --- | --- | --- | --- |
| 2026-11-18 02:42 | 6a2d912 | ibrohim (ibrokhimel) | Initial commit: UDEA anonymous confession bot |

## Sources

- GitHub: ibrokhimel/udeaanon (repository metadata, file tree, requirements.txt, commit history)
