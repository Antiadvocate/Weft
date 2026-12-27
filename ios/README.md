# Weft for iPhone

Install the experimental Weft.ipa using iLoader and your own Apple signing account. The app requires iOS 17 or newer. **Use iOS 26 or later for long background turns.** Keep the same app identifier when updating and export your saves before reinstalling or changing signing accounts.

1. In the browser version go to Tuning → Data and export your chronicle to Files.
2. Open the iPhone app. Set your model key and choose Library → Import a chronicle. Check the selected models in Tuning.
3. Submit a turn in Play. Allow notifications when prompted. Once the turn starts, switch to another app. Leave Weft in the app switcher. The alert contains no story text.

## Beta 8

In Tuning → World → Opening scene, Generate uses your narrator settings and automatically retries once if the model returns no scene. A failed attempt leaves your world and any existing opening intact. Use Retry opening to try again without rebuilding your world.

## Beta 7

The iPhone and web builds use the same [scene planner](../docs/narration.md). A direct question focuses on the person you addressed. The narrator receives the outcome of resolved attempts and the current God mode setting. Existing saves work without a conversion.

## God mode

In Do, include the effect you want along with the gesture, or use a gesture whose effect the story has already established. Say remains speech and Think stays private. Weft checks declared results before saving and can ask for a corrected scene once, which adds time and model cost. If the correction also fails, replay the action. You can keep your current save. Previously recorded scenes stay as written.

## Conversations

People can keep their intentions private and act on them. When you want someone to tell a long story or explain a process, ask them directly. Ordinary scenes can still run several paragraphs. If Weft detects an unsolicited speech, it can ask your selected narrator for one shorter draft before recording the scene. This may add time and model cost. Retrying the recording reuses the existing scene.

## World map

In **World → The map**, select a place to inspect sight, hearing, residents and routes. **GM view** shows witnesses for recorded incidents. A new campaign gives the Forge a chance to design its layout. For an existing campaign, check estimated locations before relying on long-distance visibility. Earlier memories remain in the save.

## Retry a scene

If bookkeeping fails after narration, tap **Retry recording** beneath the error in Play. This reuses the scene and gives the bookkeeper more room to finish. Model calls for recording may still cost money. If it fails again, the button stays available. **Discard scene** asks for confirmation before removing the pending draft.

Pending scenes are local to this installation for up to 24 hours. Reopen the same campaign before making edits or rolling back. An exported chronicle contains only saved turns. When upgrading from beta 2, install over the existing app with the same signing identity and app identifier. Reopening Play attempts recovery of an interrupted turn and offers the button if bookkeeping fails again.

## Continuity update

Open an existing campaign or import a chronicle. Weft checks for supported false death records and duplicate roles. Look in Tuning → Data for the repair history and the option to copy the local pre-repair checkpoint. New scenes carry recent physical changes into narration and bookkeeping. Recovery discards rejected drafts, and stale background work cannot overwrite a newly committed turn.

[Engine map](https://antiadvocate.github.io/Weft/engine-map.html) · [Audit and limits](https://github.com/Antiadvocate/Weft/blob/main/docs/engine-audit.md)

## What runs while you are away

Play and observer turns run the shared engine in JavaScriptCore on a serial queue. The app starts with the action read, then runs narration, bookkeeping, drive and voice updates and an atomic write to Application Support. A local notification reports success only after the save commits while the app is inactive. The optional web relay is unused. Model requests go to the configured endpoints. The web UI stores its own settings and credentials in app-local WebKit storage. The app has no access to Safari's saves or credentials.

On iOS 26 the app requests a user-initiated continued processing task. When iOS cannot grant it, and on earlier systems, only the ordinary brief grace period is available. System resource limits, network outages, cancellation and force-quitting can interrupt a turn. Reopen the chronicle to recover from the local journal. Recovery can require another model call. The journal can restore an unsent action or salvage a partial scene if a stream was interrupted. Local alerts depend on notification permissions and Focus. They can be changed in iOS Settings.

Optional illustrations, additional character sketches, map descriptions, world generation, time skips, and automatic follow-up turns still depend on the interface being active. A story-edit request waits for your choice.

## Build and test

With Xcode 26, Node 24 and dependencies installed via npm ci, run `bash ios/build.sh` from the repository root. The script builds the local UI and standalone engine, exercises scripted model responses, compiles the arm64 app and checks the resulting build/Weft.ipa. The GitHub Actions workflow also produces a downloadable archive. Sign the IPA when sideloading.

For a device check, import a copy of a chronicle and note the current turn. Submit an action, switch apps during generation, wait for the saved notification, then verify the turn advanced once with the recorded history. Repeat while switching during bookkeeping. Test cancellation separately and check that it produces no saved alert. Do not force-quit to test normal app switching.
