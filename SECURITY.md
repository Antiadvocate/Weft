# Weft 2 data handling

Worlds stay in a separate IndexedDB database on the web or a local file per world in the iPhone app. Exports contain the story, character memories and recent undo snapshots. Treat exports as private.

Online writing is off by default. When enabled, the game sends your key and scene information to OpenRouter. This may include the character description, setting, private goals, recent history and player input. Custom creation sends your brief and character description. The model provider processes those requests under its own terms.

The OpenRouter key is stored locally in the app or browser profile, separate from world exports. Clear the key in Settings and save to remove the Weft 2 copy. Earlier versions have their own settings. Only use the app on a device you trust. There is no cloud backup or account recovery.
