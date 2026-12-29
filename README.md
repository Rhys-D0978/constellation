# Constellation

A living star map of your Obsidian vault. Every note is a point of light that grows as you write.

![A dark map with six glowing folders, each circled by smaller dots for its notes, joined by faint lines](images/constellation.png)

The notes in this picture are made up.

- Each top-level folder is a bright star, with its notes in orbit around it.
- The more words a note has, the bigger its dot.
- Faint lines join notes that link to each other, and join each note to its folder.

## Install

1. Download `constellation-1.0.0.zip` from the [latest release](https://github.com/Rhys-D0978/constellation/releases/latest).
2. Unzip it. You get a folder called `constellation` with three files in it: `main.js`, `manifest.json` and `styles.css`.
3. Move that folder into `.obsidian/plugins` inside your vault. The `.obsidian` folder may be hidden, and you may need to make the `plugins` folder yourself.
4. Restart Obsidian.
5. Go to **Settings**, then **Community plugins**. Turn community plugins on if they are off, then turn on **Constellation**.

To open the map, click the Constellation icon in the left ribbon, or run **Open Constellation** from the command palette.

## Using it

| Do this | To |
| --- | --- |
| Point at a dot | See the note's title and word count |
| Click a dot | Open the note |
| Hold a dot | Highlight that note's connections and dim the rest |
| Click empty space | Clear the highlight |
| Drag | Move around |
| Scroll | Zoom |
| Double-click empty space | Fit the whole map in view |

You can change the dot size, glow, movement, spacing, lines and hold time in the plugin's settings.

## Good to know

- Built and tested on Windows with Obsidian 1.16.2. Other systems and versions are untested. It is set to need Obsidian 1.5.0 or newer.
- It works on desktop only, and needs hardware acceleration (WebGL 2).
- It reads your notes to count words and find links. It doesn't change them, and it sends nothing anywhere.
- It saves its settings in `data.json` and the map's layout in `map.json`, both in its own plugin folder. `map.json` contains your notes' names, folders, word counts, sizes and edit times, so leave it out if you share the plugin folder.
- This is an unofficial plugin, not made or endorsed by Obsidian. It isn't in Obsidian's community plugin list, so it won't update itself.

## Remove it

Go to **Settings**, then **Community plugins**, and uninstall **Constellation**. Your notes aren't affected.

## Build it yourself

You need Node.js.

```
npm ci
npm test
npm run build
```

The plugin is built into `dist/constellation`.

`npm run preview` makes a page containing the note titles, folders, word counts and links from the vault you give it. Don't share that page.
