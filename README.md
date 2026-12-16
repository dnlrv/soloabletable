# soloabletable

A lightweight VTT for solo tabletop RPGs that runs in your browser. Load a map, add tokens, roll dice, keep notes, and record an encounter to watch again later.

System agnostic, but has some tools that are game system independent.

I made Claude make this, because finding people to play TTRPGs with is hard these days.

There is nothing to install, no account, and no server: it's a web page, and everything you make stays in your own browser. No ads, patreon, or any bullshit like that because everything else is so expensive these days.

Don't trust the website? That's cool. Download it and run it completely local. Save your encounters to a json file to load inbetween sessions, or to prepare for future sessions.

**[Open soloabletable](https://soloabletable.com/)** in your browser and start playing.

## Getting started

1. Open the [website](https://soloabletable.com/). Or use your own copy: download this project, keep its files together in one folder, and open `index.html` in your browser.
2. Drop a map onto the page, or open **Blank battlefield** in the Map panel to start with an empty one.
3. Type a name under **Add tokens** and press **Add to map**.

Your board is saved as you go, and a downloaded copy works offline. The next time you open it, **Continue last board** brings it back.

## What's new in 1.9

- **Music, videos and pictures:** a Media panel with a playlist and an **Always playing** box for background sound, like rain and a tavern at once, each at its own volume. Everything plays in the Player View, so players hear and see it through your screen share. See [Music, videos and pictures](#music-videos-and-pictures)
- **Animated maps:** use an MP4 or WebM video as the battle map, like the looping maps many creators make for VTTs. Pause it, or pick a moment, and the Player View shows the same frame. See [Maps](#maps)
- Videos a browser can't play, such as AVI files, can be converted to MP4 with the free HandBrake

## Features

### Maps

- Load a PNG, JPG, WebP or PDF by dropping it on the page, choosing a file, or pasting an image with `Ctrl`+`V`
- **Animated maps:** load an MP4 or WebM video as the map, like the looping battle maps many creators make for VTTs. It plays silently and on repeat, in the Player View too. Pause it, or pick a moment, with the bar under its name in the Map panel, and the Player View freezes on the same frame. If one won't play, convert it as described under [Music, videos and pictures](#music-videos-and-pictures)
- Pick which page of a PDF to use
- Make a blank battlefield of up to 500 × 500 squares, in any ground color
- Pan, zoom from 3% to 1200%, and fit the map to the window
- Zoomed far out, tokens become dots and the grid skips lines, so big maps stay readable

### Grid

- Squares, pointed-top hexes or flat-top hexes
- **Match map grid:** drag a box over a square that's printed on your map, and the grid lines up with it
- Set the size, offset, color, opacity and line thickness
- Snap tokens to the grid, or place them freely
- Set the feet per square, and count diagonals as 1 or as alternating 1 and 2
- **Coordinates** like on a chess board (A1, B7, AC12): around the edges, in every tile, or both. Handy when you share your screen and a player says "move me to A3"

### Tokens

- Give each one a name, a color, and a picture if you like
- Five sizes, from Tiny to Gargantuan, with matching shapes on hex grids
- Add up to 50 at once, numbered for you (Goblin 1, Goblin 2, …)
- While you drag a token, it shows how far it has moved and where it will land
- The **On the map** list shows everyone. Once there are 12 or more tokens, you can search it by name or label
- **Add characters from file** brings the tokens from a saved scene onto your current map, with their pictures, labels and saved rolls

### Area templates

- Circles, rectangles, lines, cones and rings, sized in feet
- Quick picks for common spells, such as Fireball, Cone of Cold and Web
- Tokens inside an area light up, and the template's card lists who is in it
- Choose when a token counts as hit: when the area covers any part of its space, half of one of its squares, or its center point
- Drag a shape from the side panel onto the map, with the size, label and color you've set. Or press **Place on map** and click where it goes
- Aim cones and lines as you place them, and move, turn or resize them later

### Labels

- Make your own labels, or add 19 common ones at once (Poisoned, Prone, Concentrating, …)
- Drag a label onto a token, or onto an area template to tag everyone inside it. If several tokens are selected, dropping it on one of them tags them all
- Rename or recolor a label once, and it changes on every token that has it

### Selecting several at once

- **Draw a box:** hold on an empty spot of the map until it pulses, then drag. It works the same with a mouse and on a touchscreen
- **Add or take out one:** `Shift`+click it, on the map or in the side panel's lists. On a touchscreen, hold it and let go
- **Move them together:** drag any of them, or use the arrow keys, and they all keep their formation
- **Change them together:** make them all private or viewable, add or remove a label on all the tokens, or delete everything
- Tokens, area templates and notes can be mixed. A token is selected when its center is in the box. A template or note has to be completely inside, so boxing the goblins standing in a Fireball doesn't select the Fireball too
- Notes that are pinned to the screen can't be part of it. Duplicating, saved rolls and speech bubbles still work on one thing at a time

### Speech and thought bubbles

- Give any token a speech or thought bubble. It follows the token around the map
- Clear them all with one button

### Notes

- Sticky notes in 21 colors, or any color you pick, at any size
- Leave a note on the map, or pin it so it stays on screen while you pan and zoom
- Write with Markdown: headings, bold, italic, strikethrough, lists, checkboxes you can tick, quotes, tables, code and links

### Dice

- Roll a d4, d6, d8, d10, d12 or d20: up to 50 dice at once, with a modifier up to ±99
- See the total and every single die, with natural 20s and natural 1s pointed out
- **Saved rolls:** give a roll a label and a color, like "Kren: initiative", and roll it again with one click
- **Groups:** put saved rolls in a named group and roll them all at once
- **Rolls on tokens:** attach saved rolls to a token, and they show up as buttons beside it when you select it

### Player View

Running the game for others? **Spawn Player View** opens a second window with only the map and what's on it, without the side panel and the buttons. Share that window on Discord, or put it on a TV or a second screen, and keep the main one to yourself.

- **Private or viewable:** make any token, area template or sticky note private, and only you can see it. On your map it's see-through, with a crossed-out eye. Switch it back to viewable when it's time for the ambush. With several selected, the whole ambush appears at once
- **New items start private:** for preparing things while players are watching. Area templates also have their own **Players can see it** box, for the next one you place
- **Secret rolls:** turn on **Secret** in the dice, and only you see the results. Rolls from a private token are always secret
- It follows what you see. **Lock Player View** keeps it on one spot while you look elsewhere, and an outline on your map shows what players are looking at. Moves still show up while it's locked
- Nothing half done is shown: a token moves when you let go of it, and a note appears when you finish typing
- Undo never reveals anything: what's private stays private until you switch it yourself
- While you watch a recording, players keep seeing your own board

Private covers tokens, templates and notes, not parts of the map: there's no fog of war. Browsers stop drawing a window that's completely covered, so keep the Player View in sight while you share it: side by side with the main window, or on another screen. If nothing opens, allow pop-ups for the page.

### Music, videos and pictures

Set the mood with your own files: tavern music, rain, a boss theme, a picture of the villain, a short video. They stay on your computer, and players hear and see them through your screen share.

- **Playlist:** plays one thing at a time. Click a file to play it. Pictures and videos cover the map until they end or you stop them
- **How many times:** every file has a badge. Type how many times it plays, from 1 to 99, or tick **Loop until stopped**. For a picture, set how many seconds it stays up
- **Play the next one automatically**, and **Start over after the last one** to go round and round
- **Always playing:** pin a music track, and it moves to its own box, where it keeps playing under everything else. Rain, a crowded tavern and a fire can play at once, each at its own volume. **Turn these down while a video plays** makes room for the video's sound
- Drop files onto the Media panel, or use **+ Add files**. Music can also be dropped anywhere on the window, and a dropped folder adds the files in it. A video dropped on the map itself becomes the battle map instead
- While the Player View is open, everything plays there, in the window you share. Otherwise it plays in the main window. If you close the Player View, the music carries on in the main window
- When you share the Player View on Discord, make sure the stream's sound is on

Browsers want a click before a page plays sound. If the Player View has been refreshed, the music waits until you click anywhere in it once, and both windows tell you so.

It plays MP3, WAV, OGG, Opus, M4A, AAC and FLAC music, MP4, WebM and MOV videos, and PNG, JPG, WebP, GIF, AVIF, BMP and SVG pictures. Some videos won't play in a browser: AVI, FLV, DivX and Xvid files, movie rips with DTS or TrueHD sound, and in some browsers HEVC (H.265) video or Dolby sound. Convert those with [HandBrake](https://handbrake.fr/), which is free. Its default preset makes an MP4 with H.264 video and AAC sound, which plays in every browser.

#### Why does the browser ask before it opens my files again?

That question comes from your browser, not from soloabletable, and nothing is being uploaded.

The Media list doesn't copy your files. It only remembers where each one is, with a pointer that the browser keeps for it, and the files are played straight from your computer. When you close the browser, the browser takes back every website's access to your files. That's a safety rule of the browser, the same for every website, and a page can't turn it off.

So the next time you open the app, your list is still there, with a **Reconnect files** button. Click it, and the browser asks, in its own words, whether this page may open those files again. One answer covers the whole list.

- If your browser offers **Allow on every visit**, choose it, and it won't ask again
- If you say no, the files stay in the list, and you can reconnect whenever you like
- The page can only open the files you added. It can't look around the rest of your computer
- A file you moved or renamed is marked **Moved or renamed**. **Find it** lets you show where it is now
- Firefox and Safari don't let pages keep these pointers, so there the list empties when you refresh the page, and you add the files again

### Encounter recording

- Record a fight as a list of moves, like a chess score sheet: "Goblin 1: C4 → F6 (15 ft)"
- Captures changes to tokens, templates, labels, notes, bubbles, the grid and the map, plus every dice roll
- Undo takes a move back out of the recording. Dice rolls stay in
- Private things and secret rolls are left out. Something you reveal is in it from that moment on
- A recording keeps going if you reload the page
- Saves as a single file with its maps and pictures inside
- Watch it step by step or play it at three speeds. Your own board is untouched and comes back when you exit

### Saving

- Your board saves itself in your browser, and refreshing the page keeps it open
- Opening the app again starts with an empty board. **Continue last board** on the start screen brings back the one you had, and your last 3 boards are kept
- **New board** puts the current one away and starts over
- **Save scene file** puts the map, grid, tokens, templates, labels, notes and saved rolls in one file, as a backup or to move to another computer
- Opening a scene file replaces what's on the map. Its labels and saved rolls are added to the ones you already have
- Undo and redo, up to 200 steps

## Controls

| Action | Mouse and keyboard |
|---|---|
| Move the map | Drag an empty spot, hold `Space` and drag, or drag with the middle button |
| Zoom | Mouse wheel, `+` and `-`. `0` goes to 100%, `F` fits the map |
| Move a token, or everything that's selected | Drag it, or select it and use the arrow keys |
| Place without snapping | Hold `Alt` or `Shift` while dropping |
| Select several | Hold on an empty spot until it pulses, then drag a box. Or `Shift`+drag, which adds to what's selected |
| Add one to the selection, or take it out | `Shift`+click it, on the map or in the lists |
| Speech bubble | Double-click a token, or select it and press `Enter` |
| Thought bubble | Select a token and press `Shift`+`Enter` |
| Add a note | Double-click an empty spot on the map |
| Give a token a picture | Drop an image file onto it |
| Place an area template | Drag a shape from the side panel onto the map, or press `T` and click the map |
| Turn a template 15° | `R`, or `Shift`+`R` to turn it back |
| Duplicate | `Ctrl`+`D` |
| Delete | `Del` |
| Undo, redo | `Ctrl`+`Z`, `Ctrl`+`Y` |
| Open the dice | `D` |
| Make what's selected private, or viewable again | `V` |
| Lock the Player View, or let it follow you again | `K` |
| Show or hide the grid | `G` |
| Show or hide coordinates | `C` |
| Show or hide names | `N` |
| Show or hide labels | `L` |
| Show or hide the side panel | `Tab` |
| Cancel or deselect | `Esc` |
| Take a picture or video off the main window's map | `Esc` |
| During a replay | `←` `→` step, `Space` plays and pauses, `Home` and `End` jump to the start and end |

The full list, including the Markdown for notes, is in the app under **Controls & shortcuts**.

### Touch screens

It works by touch on tablets, and a large touchscreen can be your tabletop.

- Drag an empty spot to move the map, and pinch to zoom
- Tap a token to select it, and drag it to move it
- Hold on an empty spot until it pulses, then drag a box to select several things. Hold one more and let go to add it, or to take it out. For a note, hold its top strip
- Drag area templates and labels sideways out of the side panel, onto the map. Up and down scrolls the panel
- Move a note by its top strip. On a small note, its buttons work for that too
- Double-tap a token for a speech bubble, or an empty spot for a note
- Undo and redo are in the bar at the bottom right
- In the Media panel, tap a file to play it, and drag its grip to move it in the list
- The Player View may open as a new tab instead of a window on a tablet. It's made for a computer with room for two windows

Phones aren't recommended: there isn't enough room for the map and its tools.

## Your data

- Nothing you load or make is uploaded. There are no cookies and no tracking.
- Music, videos and pictures in the Media panel stay on your computer. The list only remembers where they are: see [Why does the browser ask before it opens my files again?](#why-does-the-browser-ask-before-it-opens-my-files-again)
- The website is hosted on GitHub Pages, and [GitHub logs the IP addresses of visitors](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) for security. Opening a downloaded copy from your own computer avoids that.
- Boards are saved in your browser profile, and only once you've put something on one. Another browser, browser profile, computer login or computer can't see them.
- **If you share a computer, others may be able to see your boards.** There are no accounts, so anyone using the same browser profile can open your saved boards, delete them, or push them out by making new ones. To leave nothing behind, save a scene file if you want to keep the board, press **New board**, then use **Delete saved boards** on the start screen. Or use a private window, which forgets everything when you close it.
- Clearing your browsing data also deletes your boards. Only your last 3 are kept, so **save a scene file for anything you want to keep.**
- The app makes no outside requests, with one exception: if the `lib` folder is missing, opening a PDF downloads the PDF reader from jsDelivr. As an alternative to that, just screenshot the image from your PDF and just paste it directly into the map.

## Good to know

- Undo covers tokens, templates, labels, notes, bubbles, saved rolls and switching the grid's shape. It doesn't cover loading a map or adjusting the other grid settings.
- A scene file keeps the PDF page you were using, not the whole PDF.
- Scene files include your private things, marked as private. Anyone you give the file to can read them.
- An animated map goes inside scene files and recordings like a picture does, so they're a bit bigger than the video itself.
- The list of dice results starts empty after a reload. Saved rolls are kept.
- The Media list belongs to your browser, not to a board: it stays the same when you switch boards, and it isn't in scene files or recordings.
- It was tested in Chromium-based browsers, such as Microsoft Edge. Other modern browsers may work but haven't been tested.

## Project files

Plain HTML, CSS and JavaScript, with no build step.

| File | What it is |
|---|---|
| `index.html` | The page |
| `styles.css` | How it looks |
| `app.js` | How it works |
| `lib/` | The PDF reader, with its own license |
| `LICENSE` | The license for everything else |

## License

soloabletable is under the [MIT License](LICENSE): use it, change it and share it as you like, as long as you keep the copyright notice and the license text with it.

PDF maps are read with [PDF.js](https://mozilla.github.io/pdf.js/) by Mozilla, in the `lib` folder, which is under the [Apache License 2.0](lib/LICENSE).
