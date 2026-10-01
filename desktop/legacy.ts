/**
 * What the app was called before the project was renamed from Echo Strike to Scrim: the one place its old names are
 * written. Each is needed once per machine, to bring along or clear away what was kept under it:
 *
 *  - the profile folders (%APPDATA%\Echo Strike, and the dev build's %APPDATA%\Echo Strike (dev)) become the new
 *    ones on the first start under the new name (args.ts profilePlan, profile-move.ts);
 *  - the settings the bundled build kept on its old origin are carried to the new one (settings-carry.ts);
 *  - the installer removes the old install folder and its two shortcuts, and does not install while the old app runs
 *    (install.ts); the build removes the folder it packaged under the old name (build.ts).
 *
 * The names are read off the last build under the old name, not derived: the profile folder is Electron's default,
 * %APPDATA%\<the app's name>, and its name was that build's `productName` (resources\app.asar's package.json),
 * "Echo Strike" — with the space that the exe and the install folder did not have.
 */

/** The product name: the profile folder under %APPDATA% (the dev build's with " (dev)" after it), and the shortcuts. */
export const LEGACY_APP_NAME = "Echo Strike";
/** The exe, and the folder under %USERPROFILE% it was installed in. */
export const LEGACY_EXE_NAME = "EchoStrike.exe";
export const LEGACY_INSTALL_FOLDER = "EchoStrike";
/** What desktop/build.ts packaged. */
export const LEGACY_PACKAGED_DIR = "release/EchoStrike-win32-x64";
/** The host of the bundled build's origin. */
export const LEGACY_HOST = "echo-strike";
