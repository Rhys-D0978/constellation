<h1 align="center">Constellation</h1>

<p align="center">Turn your Obsidian vault into a star map that grows as you write.</p>

<p align="center">
  <a href="https://github.com/Rhys-D0978/constellation/releases/download/1.0.0/constellation-1.0.0.zip"><strong>Download v1.0.0 (ZIP)</strong></a> &nbsp;·&nbsp;
  <a href="#install">Install</a> &nbsp;·&nbsp;
  <a href="#controls">Controls</a> &nbsp;·&nbsp;
  <a href="https://github.com/Rhys-D0978/constellation/releases">Releases</a>
</p>

![Six bright folder stars surrounded by smaller note dots and linked by fine lines](images/constellation.png)

*Example vault with fictional notes.* Each bright star represents a top-level folder. Longer notes appear as larger dots in orbit around it. Fine lines show folder membership and links between notes.

## Install

**Obsidian desktop 1.5.0+** with hardware acceleration (WebGL 2). Tested on Windows with Obsidian 1.16.2. Other systems and versions are untested.

1. Download [`constellation-1.0.0.zip`](https://github.com/Rhys-D0978/constellation/releases/download/1.0.0/constellation-1.0.0.zip) and unzip it.
2. Move the whole `constellation` folder into `.obsidian/plugins/` inside your vault. Show hidden folders if needed and create `plugins` if it's missing.
3. Restart Obsidian. In **Settings → Community plugins**, enable community plugins if needed, then switch on **Constellation**.
4. Run **Open Constellation** from the command palette or click the star map icon in the left ribbon.

> [!TIP]
> If the plugin doesn't appear, check that `main.js`, `manifest.json` and `styles.css` sit directly inside `.obsidian/plugins/constellation/`.

## Controls

**Hold a note to trace its links.** Release the mouse and the highlight stays in place while you pan or zoom. Hold another note to switch focus.

| Action | Result |
| --- | --- |
| Hover over a note | See its title and word count |
| Click a note | Open it in Obsidian |
| Click empty space | Clear the highlight |
| Drag or scroll | Pan or zoom |
| Double-click empty space | Fit the whole map in view |

In **Settings → Constellation**, adjust dot size, glow, movement, spacing, line brightness and hold time. Set **Faint lines** to zero to hide the background lines.

## Privacy

Constellation reads your notes locally to count words and find links. It never edits your notes or sends them anywhere.

The plugin stores settings in `data.json` and the layout in `map.json`. **Keep `map.json` private.** It includes note names, folders, word counts, file sizes and edit times.

<details>
<summary><strong>Updates and removal</strong></summary>

Check [Releases](https://github.com/Rhys-D0978/constellation/releases) for updates. This unofficial plugin is independent of Obsidian and isn't listed in its community catalogue, so updates are manual.

To remove it, uninstall **Constellation** under **Settings → Community plugins**. Your notes stay intact.

</details>

<details>
<summary><strong>Build from source</strong></summary>

With Node.js installed, run these commands from the project folder.

```sh
npm ci
npm test
npm run build
```

The plugin builds into `dist/constellation`.

**Keep the preview private.** `npm run preview` creates a page containing note titles, folders, word counts and links from the vault you select.

</details>
