<div align="center">

<img src="build/icon.png" width="112" alt="SpritePad icon">

# SpritePad

**A pixel art, animation and tilemap editor for Mac and Windows.**

[**Download**](https://github.com/Asxeyt/SpritePad/releases/latest) · [Features](#features) · [Install](#install) · [Build from source](#build-from-source)

![SpritePad with an animated campfire scene](docs/images/editor.png)

</div>

## Features

**Draw**
- 27 tools, including a Pixel Perfect pencil, shapes, curves, spray, gradients and a shading tool
- Symmetry, tiled mode, custom brushes and pen pressure
- Magic wand, lasso and other selections, with RotSprite rotation

**Color**
- RGB, indexed and grayscale sprites, with dithering and Shading Ink
- Darker and lighter shades of any color, and color theory harmonies you can apply to a whole sprite
- Palette files such as `.gpl`, `.pal` and `.act`

**Animate**
- Layers and groups, linked cels, tags, onion skin and a live preview

**Make games**
- Tilemaps and tilesets, slices, sprite sheets, texture atlases and JSON export

**Automate**
- Lua scripts, recorded workflows, extensions and a command line tool ([guide, in Turkish](docs/otomasyon.md))

**Make it yours**
- 7 themes, and every keyboard shortcut can be changed
- Drag panels where you want them, or stack them as tabs
- English and Turkish interface

### Two pages, one stroke

Drag a tab to any edge of the canvas to see two sprites side by side or stacked. You can draw on both without switching tabs, and a stroke even continues from one canvas to the other.

![Two sprites open side by side](docs/images/side-by-side.png)

### Drawn with SpritePad

<img src="docs/images/campfire.gif" width="384" alt="Animated pixel art campfire at night">

## Install

Get the file for your computer from the [latest release](https://github.com/Asxeyt/SpritePad/releases/latest):

| Computer | File |
|---|---|
| Mac with Apple silicon (M1 or newer) | `SpritePad-…-mac-arm64.dmg` |
| Mac with an Intel processor | `SpritePad-…-mac-x64.dmg` |
| Windows (64-bit) | `SpritePad-…-windows-setup.exe` |

**Mac:** open the `.dmg` and drag SpritePad into Applications.
**Windows:** run the `.exe` and follow the installer.

SpritePad is not code-signed yet, so your computer will warn you the first time you open it:

- **Mac:** go to System Settings → Privacy & Security and choose **Open Anyway**.
- **Windows:** choose **More info → Run anyway**.

## Getting started

1. Press <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>N</kbd> to create a sprite.
2. Pick a color and start drawing.
3. Press <kbd>F1</kbd> to see every shortcut, or <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd> to open the settings.

## File formats

| | |
|---|---|
| Open and save | `.aseprite`, PNG, GIF, JPG, BMP, TGA, PCX, FLC |
| Export | Sprite sheets and atlases (PNG + JSON), slices |

## Early version

This is the first public release. Please save often and keep backups of important work. Graphics tablets and files made with other editors have not been tested widely yet. If something goes wrong, [open an issue](https://github.com/Asxeyt/SpritePad/issues) and say which system you use and what you did.

## Build from source

You need [Node.js](https://nodejs.org) 24.

```sh
npm install
npm start            # build and open
npm test             # unit tests
npm run test:e2e     # tests in a real window
npm run dist:mac     # .dmg files in dist/
npm run dist:win     # Windows installer in dist/
```

Built with Electron, TypeScript and React. The code comments are in Turkish.

## License

Copyright © 2026 Asxeyt. All rights reserved. You are free to download and use SpritePad, and everything you draw with it is yours. The source code is published for reading and is not under an open source license. Licenses of the open source packages it uses are included with the app.
