<p align="center"><strong>English</strong> · <a href="README_AR.md">العربية</a></p>

<p align="center"><img src="assets/showcase/banner-en.svg" alt="Mihrab for Desktop — A Waqf for the sake of Allah for Muslims worldwide" width="100%"></p>

# Mihrab for Desktop

Mihrab is a calm, offline-first daily companion for **prayer times, Quran reading & memorization (Hafs and Warsh), Adhkar, authentic Hadiths, and distraction-free YouTube lessons**, featuring a pre-prayer preparation screen, modern and traditional themes, and 7 interface languages.

This project is dedicated as a **Waqf (ongoing charity) for the sake of Allah Almighty for Muslims worldwide** — free, ad-free, subscription-free, and requiring no account.

## Download

Available for Windows 64-bit:

- [Download Installer (`Mihrab-Setup.exe`)](https://github.com/Mohamed2006-Dev/mihrab-app/releases/latest/download/Mihrab-Setup.exe)
- [Download Portable (`Mihrab-Portable.exe`)](https://github.com/Mohamed2006-Dev/mihrab-app/releases/download/v1.0.4/Mihrab-Portable.exe)
- [All Releases & Checksums](https://github.com/Mohamed2006-Dev/mihrab-app/releases)

## What's New in [1.0.4](https://github.com/Mohamed2006-Dev/mihrab-app/releases/tag/v1.0.4)

### Recitation, Memorization & Repeat Scripting
- **Full Recitation Player within Wird Bounds**: Choose start and end points by surah, page, rubʿ, hizb, juz, or ayah, with ±5s seek, speed control, and persistent playback controls.
- **Flexible & Automatic Repetition**: Repeat passages or individual ayahs with configurable pauses, plus automatic ayah-length repetition with an explicit cap.
- **Repeat Command Language & Editor**: Dedicated syntax-highlighted script editor with line numbers, autocomplete suggestions, saved presets («My Presets»), and an interactive guide.
- **Upgraded Download Manager & Lighter App**: Displays all 114 surahs individually for Hafs and Warsh with instant search by name or number, filter tabs (`All` / `On this device` / `To download`), and on-demand audio downloads (removing bundled audio to keep the app lightweight).

### Nabra Assistant
- Interactive assistant for building customizable memorization & revision plans and converting them directly into repeat scripts.
- Local prayer-time queries and Tajweed rule lookups (Hafs) powered directly by Mihrab's built-in engines.
- Supports local models (Ollama, LM Studio, GGUF files) and OpenAI-compatible external providers with encrypted key storage.

### Prayer Engine, Mushaf, Local Sync & Settings
- **Local Prayer-Time Engine**: Solar position calculation and regional calibration for accurate local prayer times and alerts.
- **Mushaf & Reading Experience**: Searchable surah list, improved bookmarking, and refined Hafs & Warsh page layouts.
- **Local Sync & Settings**: Organized pairing UI, updated brand icons, performance modes, lesson channel manager, and comprehensive 7-language localization (`ar`, `en`, `fr`, `tr`, `id`, `ur`, `bn`).

## Project Structure

```text
mihrab-desktop/
├── main.js                          # Electron entry point, windows, tray, updater, and IPC
├── preload.js                       # Secure ContextBridge API between UI and main process
├── package.json                     # Project metadata, dependencies, and electron-builder config
├── data/                            # Local reference data (cities, Quran metadata, Hadiths, channels)
├── themes/                          # Modern and traditional visual themes
├── scripts/                         # Locale validation/sync scripts and NSIS installer helpers
├── assets/showcase/                 # Repository banners (Arabic & English)
└── src/
    ├── engines/                     # Core engines (local solar prayer times, Quran, Hadith, sync, performance)
    ├── ui/
    │   ├── index.html               # Main UI layout and dialogs
    │   ├── renderer.js              # UI controller and navigation
    │   ├── quran-reader.js          # Offline Mushaf reader (Hafs & Warsh), bookmarks, and Tajweed
    │   ├── recitation.js            # Recitation player, repeat DSL editor, and download manager
    │   ├── recitation-catalog.js    # 114-surah catalog, ayah timings, and release audio URLs
    │   ├── nabra-*.js               # Nabra assistant, Wird context, interactive guide, and guardrails
    │   ├── locales/                 # 7-language translation files (ar, en, fr, tr, id, ur, bn)
    │   └── assets/                  # App icons, fonts, Mushaf page layouts, and alert audio
    ├── assistant-providers.cjs      # External & local AI provider integration (OpenAI / Ollama / LM Studio)
    ├── assistant-gguf.cjs           # Local GGUF model runner for desktop
    ├── assistant-trust.cjs          # Encrypted API key storage
    ├── recitation-cache.cjs         # Local cache for downloaded surah recitations
    └── windows-voice-input.*        # Windows voice dictation support
```

## Build from Source

Requires Node.js and npm:

```sh
npm ci
npm start
```

## License & Rights

This project is released under the **[Mihrab Non-Commercial Islamic Waqf License](LICENSE)**:

- **Permitted (Strictly Non-Commercial)**: You may use, study, modify, and redistribute this project **only** for purposes that please Allah Almighty and **strictly non-commercial** purposes, **provided that you include a copy of the official `LICENSE` file from this repository and give clear attribution to the Mihrab project**.
- **Strictly Prohibited**: **Any commercial use is strictly forbidden.** You may not use, bundle, or consume any of its code, assets, data, or files in any commercial or monetized project.
- Third-party libraries, fonts, and external content remain subject to their own respective licenses.
