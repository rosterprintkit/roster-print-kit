# Roster Print Kit

**Turn a team roster and a folder of player photos into finished 8 × 10 memory mates.**

A free tool for photographers who shoot youth sports. It runs in your web browser and works without an internet connection. Your photos and roster stay on your computer.

**[Try it in your browser](https://rosterprintkit.github.io/roster-print-kit/)**

![The kit open with its sample team](docs/screenshot.png)

> **This is an early test version.** It has been tested with generated images, not on a real job. Look over every print before you send an order to a lab.

## Get started
1. Download `Roster-Print-Kit.zip` from the Releases page and unzip it.
2. Double-click `Roster Print Kit.html`. A drawn sample team opens.
3. Load your roster, then your player photos, then one team photo for each team.
4. Answer the question for any player marked for checking.
5. Press **Export**. You get a ZIP with one print for each ready player, plus a report listing everyone who was skipped.

## Your roster
Save it from your spreadsheet as **CSV UTF-8**. Only `Name` is required.

| Name | Number | Team | Photo |
|---|---|---|---|
| Maya Ortiz | 4 | Riverside Foxes | |
| Theo Lindqvist | 7 | Riverside Foxes | IMG_0412.jpg |

Name photo files after the player, such as `Maya Ortiz.jpg`, or put the file name in the Photo column. `sample-roster.csv` shows the format.

## How it avoids mix-ups
- An exact name match, or your Photo column, is used automatically. Anything less certain waits for you to confirm it.
- If two photos fit one player, it asks you to choose.
- Loading a new roster removes the last job's photos.

**Check these yourself:**
- If the Photo column is wrong, the print can be wrong too.
- If a team name looks like a surname, `Ana Lee Smith.jpg` can be read as Ana Lee from team Smith.

## What you get
2400 × 3000 pixel JPEGs, tagged 300 pixels per inch, in a folder for each team. You can change the team color, the season text and each player's crop.

## Limits
- One layout and one size.
- JPEG, PNG and WebP photos only.
- Lettering uses fonts on your computer, so it can look different on another one.
- Not tested in Safari or Firefox, or on Windows.
- Not checked against any print lab's requirements.

## Tell me what is missing
Open an issue. **Never attach real player photos, names or rosters.** Issues are public. Describe the problem, or use made-up names.

## License
Free to use, including for paid photography work. You may change and share it, but not offer it as a competing product. The full terms are in [LICENSE.md](LICENSE.md) (PolyForm Shield 1.0.0).

## For developers
Edit `src/`, then run `python3 build.py` and `node --test tests/`. There are no dependencies to install.
