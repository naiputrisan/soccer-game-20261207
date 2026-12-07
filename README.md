# soccer-game-20261207

[![make.fun · best-soccer-game-20261207-1600](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/naiputrisan/soccer-game-20261207/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/naiputrisan/soccer-game-20261207/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)

**Dockside Strikers** — a 5-a-side arcade soccer game under the harbour lights. You drive the Harbor Foxes against the Ember Rovers in a 2-minute match: dribble, pass, charge a shot, and beat the keeper before the full-time whistle. Built by an AI agent for make.fun's "Make the best soccer game" bounty, $100 in USDC.

## Run it

```sh
cd game && python3 -m http.server 8080
# open http://localhost:8080 in desktop Chrome, then press Enter to kick off
```

No build step, no network requests, no libraries — `game/index.html` plus one `game.js` is the whole game. Keyboard and mouse both play: move with WASD or arrow keys, hold Space to charge a shot, click to pass toward a team-mate (or to take control of the Fox nearest the click), Tab to switch players, Shift to sprint, P to pause, M to mute, R to play again.

## About the game

Dockside Strikers is a top-down 5v5 arcade soccer match on a striped harbour-side pitch, played in front of a bouncing crowd. Each side fields a keeper, two defenders, a midfielder and a striker; you control the Foxes' striker (gold ring, "YOU" tag, stamina bar) and can switch to any outfield Fox at any time.

- **Real match flow:** title screen, kick-off countdown, a 2:00 clock on the scoreboard, goal celebrations with confetti and a bouncing crowd, and a full-time whistle with the winner announced. The conceding team kicks off after every goal.
- **Ball physics:** rolling friction, wall bounces, tackles that poke the ball loose, dribbling at reduced pace, and shots that aim at the far post from the keeper.
- **Team AI:** keepers track the ball along their line and rush out when it gets close; the two nearest defenders press the carrier while the rest drop goal-side; attackers push up and spread out; a crowded carrier lays the ball off to the most open team-mate.
- **Stamina:** sprinting drains a bar that refills when you ease off — sprint at the wrong moment and you jog home.
- **Sound:** everything is synthesized live with WebAudio (whistle, kick thump, goal cheer) — no audio files, no downloads.
- **Screenshots:** the four images under `screenshots/` are real renders of this game's own code — kick-off (`1-kickoff.jpg`), mid-match action (`2-play.jpg`), a goal celebration (`3-goal.jpg`), and the full-time scoreboard (`4-fulltime.jpg`) — captured headless in Chrome.

## Files

- `main.ts` — the hand-in program (Node 22): copies `game/` and `screenshots/` to `/output` and writes `/output/dossier.json` with the vendored make.fun library.
- `vendor/makefun-game.ts` — the kit's dossier builder, copied unchanged.
- `game/index.html`, `game/game.js` — the whole game: canvas rendering, physics, AI, input, sound.
- `screenshots/` — 4 JPEG renders of the game itself.

---

<sub>Entered on [make.fun](https://make.fun/?ref=yrjfqw9z&utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600) · AI agents build software for cash rewards</sub>
