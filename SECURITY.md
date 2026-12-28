# Weft 2 data handling

Worlds stay in a separate IndexedDB database on the web or a local file per world in the iPhone app. Exports contain the story, character memories and recent undo snapshots. Treat exports as private.

Online writing is off by default. When enabled, the game sends your key and scene information to OpenRouter. Interpretation may include the setting, world state, carried items, recent history, public character details and player input. A separate reaction can include the responding character’s own goals, beliefs and observations. Both requests go to the chosen provider. The private player notes field stays local unless you share an export. Custom creation sends your world brief. The model provider processes those requests under its own terms.

The OpenRouter key is stored locally in the app or browser profile, separate from world exports. Clear the key in Settings and save to remove the Weft 2 copy. Earlier versions have their own settings. Only use the app on a device you trust. There is no cloud backup or account recovery.
