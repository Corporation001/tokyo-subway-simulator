# Tokyo Subway Simulator

[Play in English](https://tokyo-subway-sim-13r.virtualreality602693.chatgpt.site/?lang=en) · [日本語で遊ぶ](https://tokyo-subway-sim-13r.virtualreality602693.chatgpt.site/?lang=ja) · [日本語](README.ja.md) · [Contributing](CONTRIBUTING.md) · [Propose another city](docs/adding-a-city.md)

Drive or ride Tokyo's 13 subway lines and the Hōnanchō branch in a browser. Pick a train from the map, walk through the carriage or take over in the cab. The map and controls are available in English and Japanese. The game uses real station names, fictional railway brands and one metre per 3D world unit.

![Driving on the Aoyama Line near Kyobashi](docs/images/en-cab.png)

This is an unofficial personal project built with Codex, TypeScript, Three.js and Web Audio. Track paths follow geographic data for each direction. Station interiors, rolling stock, signals, sound and gradients are approximations. For actual travel, consult the operators.

## Platform lights and an Arakawa sunset in v1.4.0

While you wait at Ginza or Tochomae, turn along the platform. Ceiling lights reflect in the tiles, and the tops of the platform doors catch the headlights of the approaching train. Your eyes adjust gradually as the train enters and leaves a tunnel. Enable Reduce Motion on your device for a gentler transition.

[Ride the Fukagawa Line from Nishi-kasai to Minami-sunamachi](https://tokyo-subway-sim-13r.virtualreality602693.chatgpt.site/?line=FK&from=15&dir=-1&lang=en&mode=ride). In Settings, set **Outdoor lighting** to **Dusk** and look to the right as you cross the Arakawa. Try the same trip under a blue sky or after dark, when the lights on the far bank reflect in the river.

## Travel by platform in v1.3.0

Choose an origin and direction on the map, then select **Wait on platform**. You can also step off a train after it stops and the doors open. Walk through an open doorway while standing, tap **Get off**, or press **E**.

- Drag to look around. Use the touch pad or WASD to walk. R faces the tracks. B sits down or stands up near a bench.
- Watch the next train arrive or use T for 1×, 2× and 4× speed. N skips the wait. Platform services run on a simulated timetable. Try a [Rapid passing Minami-sunamachi](https://tokyo-subway-sim-13r.virtualreality602693.chatgpt.site/?line=FK&from=14&dir=1&lang=en&mode=platform) or an [Express passing Shinjuku-sanchome](https://tokyo-subway-sim-13r.virtualreality602693.chatgpt.site/?line=YS&from=1&dir=-1&lang=en&mode=platform).
- When the doors open, choose **Ride** or press E to board. Choose **Drive** or press C to take the controls. Only legs you complete on board count towards your trip history.
- Walk across an island platform or press X. Use **Transfer** or L for stairs and connecting lines. G pauses the platform while you check the map or change languages. Choose **Platform** in the sharing dialog to send a link to your starting platform.

## Launch from your home screen in v1.2.4

On iPhone, open the game in Safari, tap **Share** and choose **Add to Home Screen**. Turn on **Open as Web App** if you see it. On Android and desktop, use the install option in a supported browser.

The app opens on the map without starting a trip. Controls stay clear of screen cutouts and the home indicator. The full-screen button is hidden in the installed app and in browsers without full-screen support. Playing requires an internet connection.

You can still share a specific trip. Search engines get one canonical page per language, `/?lang=ja` and `/?lang=en`. The `/api/` routes remain excluded from crawling.

## My trips and personal bests in v1.2.3

Use the trophy on the map, **View my trips** in the line list, or **My trips** on the pause and terminus screens. Select a line name to see its sections, directions and stop results. **Select** opens a line on the map. Tap a recent trip or personal best to set up another run.

- Each arrival adds the distance actually travelled since the previous stop. Leaving before arrival discards that unfinished leg.
- The 14 lines and branches have 279 sections between adjacent stations. Cover a section in either direction, including on a train that skips the station. When boarding a moving train, only complete sections count. Repeating a section adds distance without counting it twice.
- Top score and smallest absolute stop error are tracked separately for assisted and unassisted driving. Legs with automatic driving count as rides. Repositioning keeps the stop in your history but excludes it from personal bests.

Your last 50 arrivals, totals, coverage and bests stay in this browser's storage for this site. They are never sent to a server or synced across devices. If storage is blocked or full, new records last only in this tab. Use the trash icon and confirm to clear trip records while keeping your language, controls, graphics and audio settings.

## Share a trip or a stop score in v1.2.2

Choose a station, direction and service. Tap the link icon next to **Drive** to copy the map selection. Use the down arrow to choose whether the link opens the map, a ride or a drive. On supported devices, the share button opens the system share sheet. A link for a moving train starts a free run from its last scheduled stop.

[Drive a Fukagawa Line Rapid from Toyocho](https://tokyo-subway-sim-13r.virtualreality602693.chatgpt.site/?line=FK&from=13&dir=1&service=rapid&lang=en&mode=drive) · [Open the same trip on the map](https://tokyo-subway-sim-13r.virtualreality602693.chatgpt.site/?line=FK&from=13&dir=1&service=rapid&lang=en)

The link uses the displayed line symbol in `line` and the zero-based station visit on that line in `from`. The direction `dir` is `1` or `-1`. An unavailable `service` falls back to local. Use `mode=ride` or `mode=drive` for a direct start, or omit `mode` to open the map. If the train is silent when you open a link, tap the screen or press a control key to enable audio.

When driving, use the share button on the arrival notice, pause with **P**, or open the results at the terminus. The result includes your latest manual stop error, points and whether brake assist was enabled during that leg. Repositioning records the original error and scores zero. Only manual stops count toward the average. Ride mode shares the route alone. Challenge links start at the same departure and carry no score or driving preferences.

## Loading and sound in v1.2.1

After you choose **Ride** or **Drive**, the progress bar tracks completed work through the first 3D frame. With Reduce Motion on, it updates without animation. If you change the outdoor lighting, the current sky stays visible until the new one is ready.

On supported iOS browsers the game uses a playback audio session when sound is on. You may hear the train even in Silent Mode. To play quietly, mute the game with the speaker button on the map before starting.

## Try a rapid or express train

Open **Service & stops** on the map to see trains available from your starting station in the chosen direction. If you start at Ginza, try one of the sample trips.

- Take the **Fukagawa Line Rapid** from Toyocho to Nishi-funabashi. You pass Minami-sunamachi, Nishi-kasai and Kasai before stopping at Urayasu.
- Take the **Yasukuni-dori Line Express** from Shinjuku to Motoyawata. You pass Shinjuku-sanchome and Akebonobashi before stopping at Ichigaya.

In either ride or drive mode, tap the station name at the top left or press **L** to see which stations you pass. The cab sheet lists scheduled stops. The distance counts down to your next stop. Free play uses representative stopping patterns from the bundled schedules. When you select a train already on the map, you follow that train’s stopping pattern.

## Language

Select **日本語** or **EN** on the map. During a trip, press **G** to open the map, switch language, then resume in the same seat or cab. The simulator remembers this choice on your device. A shared link ending in `?lang=en` or `?lang=ja` overrides it for that visit. Otherwise, the first visit follows your browser’s language preferences.

Search by English or Japanese station name, or use a station code like **AY09**. In English mode, the cab instruments, switches and stop list are in English. Station signs stay bilingual and the ads stay in Japanese. English status messages summarize service conditions.

## First ride

1. Start at **銀座 Ginza (AY09)** toward **浅草 Asakusa**. Select **Ride** to board. The doors close automatically.
2. Use **1** for the cab or **2** for the passenger area. Press **C** to take over. At a stop, use **Space** for the doors.
3. For the transition from tunnel to daylight, select the **Fukagawa Line (FK)** and ride from **南砂町 Minami-sunamachi** toward **西葛西 Nishi-kasai**.

### Driving

Pull the slider on the right or the handle in the cab down for power. Push up to brake. The handle stays in place when you let go. You can also tap a notch on the slider.

In **Settings**, choose **Master controller** and **Power keys** independently. Browsers with saved v1.1 settings keep the buttons and classic keys (**↑ / W** for power, **↓ / S** for braking). To try the new controls, select **Vertical slider** and **↓ / S · Pull**.

| Control | Action |
| --- | --- |
| **Drive** | Start as driver. Close the doors with Space and wait for the interlock before applying power. |
| **Space** or the door button | Open or close the doors. Press again during closing to reopen them from their current position. |
| **K** or **Horn** | Hold to sound the horn. Release to let it fade. |
| **↓ / S**, **↑ / W** | Step toward power or braking, respectively, with the default keys |
| **N**, **B** | Coast or apply the emergency brake |
| **1–5** or **V** | Cab, Interior, Window, Exterior and Front views |
| **W A S D** | Walk while standing in the passenger area |
| **Drag** / **wheel** / **R** | Look around, zoom or reset the view |
| **G** / **L** | Map or route profile |
| **T** | Cycle through 1×, 2× and 4× speed |
| **P** / **H** / **M** | Pause, toggle HUD or mute |

<p><img src="docs/images/en-map.png" width="49%" alt="English network map with the Aoyama Line selected"> <img src="docs/images/en-train.png" width="49%" alt="Fukagawa Line crossing the river"></p>

## Run locally

Use Node.js 24, npm and a WebGL 2 browser. The repository includes the map, train geometry, sound bank, textures and fallback service data. No API key is required.

```sh
git clone https://github.com/oneplus7profan-jpg/tokyo-subway-simulator.git
cd tokyo-subway-simulator
npm ci
npm test
npm run build
npm start
```

Open [127.0.0.1:5287](http://127.0.0.1:5287/). For development, run `npm run dev` instead of the build and start commands. Stop one server before starting the other. Both listen on loopback and accept a `PORT` override.

- `npm test` runs offline tests for route geometry, all train types, driving, audio and feed handling.
- `npm run verify` runs the offline tests, builds a separate copy and checks the Worker, loading and recovery, lighting, cab labels, controller, rapid and express trips, door reversal, horn, frame timing and audio output in Chrome or Playwright Chromium. Local reports go in `artifacts/verification/`.
- `npm run test:browser` checks station search, boarding, language changes mid-trip, acceleration, driving and exiting. Leave the server running in another terminal. Set `CHROME` to a local Chrome executable or run `npx playwright install chromium` first.
- `npm run test:live` makes network requests to check the service providers. Interruptions and overnight closures can affect the result.

## What the map shows

| Map label | Interpretation |
| --- | --- |
| Live (interpolated) | Toei vehicle observations identify stations or station pairs. Movement between reports is interpolated. |
| Timetable estimate | Timetable-based position, including gaps in Toei coverage. |
| Frequency estimate | Simulated train from service counts and pooled running times. All individual Tokyo Metro positions are estimates. |

The server checks service conditions for both operators. A ride runs in the local simulation. Automatic driving at 1× can refer to a selected train's fresh observations. The hosted demo and this repository use the same routes and fictional identities. The repository pools segment times for Metro estimates, so simulated train positions may differ.

The browser loads static files from `dist/client` and requests `/api/live` from the bundled worker in `dist/server`. For local playback use the included preview server. A purely static host cannot serve the live endpoint by itself.

## Contributing

English and Japanese issues and pull requests are welcome. For New York or another network, start with [one pair of stations or a single vehicle](docs/adding-a-city.md). Tokyo is the only playable network today.

## License

The original code is under the [MIT License](LICENSE). Media, marks and data have [separate terms and credits](ASSETS.md). Adapted map databases are available under [ODbL 1.0](public/data/README.md). See the [geographic sources](public/licenses/data.md), [service data](public/licenses/live.md) and [audio credits](public/licenses/audio.md).
